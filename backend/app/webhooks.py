"""汎用Webhook通知（Phase 1: ノーコード連携用）。

app.notifications.send_alarm_discordはDiscord専用の固定フォーマットだが、こちらは
任意のURLへ素のJSONをPOSTするだけの汎用版。Zapier/Make/n8n等のノーコード自動化
サービスに繋ぐことを想定しており、利用者はコードを一切書かずに外部連携できる
（docs/architecture.md §7 通知 参照）。

SSRF対策: 利用者が指定したURLへサーバー側から送信するため、内部ネットワーク
（ループバック・プライベートIP・メタデータ用アドレス等）を叩けないように検証する。
登録時（API）と送信時の両方で行う（送信時は、登録後にDNSの向きが変わる場合に備える）。
リダイレクトは追わない（httpxの既定どおり）。公開URLから内部へ転送されるのを防ぐため。

検証の流れ: URL の形（https）→ ホスト名を IP に解決 → すべての IP が公開アドレスか を確かめる。

【誰が・いつ呼ぶか】
- send_webhook(url, payload, tenant): ingest_buffer.py が、測定値の受信・アラーム発生のたびに、
  バックグラウンドで呼ぶ（結果は待たない）。payload = 送る内容（dict）。失敗してもログだけ。
- check_webhook_url / assert_webhook_url_allowed: api/webhooks.py と api/settings.py が、
  送信先の URL を登録するときに呼ぶ（危険な URL は 400 で断る）。send_webhook も、送る直前に呼ぶ。
- close_client: main.py が、アプリの停止時に呼ぶ。
"""

import asyncio
import ipaddress
import logging
import socket
from typing import Any
from urllib.parse import urlparse
from uuid import UUID

import httpx

from app.config import settings
from app.send_gate import SendGate

logger = logging.getLogger(__name__)

# 値の受信ごとに送るため、大量の取り込みで送信が一気に増える。同時に送る数と、
# 送信待ちの数に上限を設け、送信先が遅いときにメモリ・スレッド・接続を使い切らないようにする。
# SaaS 版は、ワークスペースごとの上限もある（1 つのワークスペースが全体を詰まらせないように）
MAX_CONCURRENT_SENDS = 10
MAX_PENDING_SENDS = 1000
# ワークスペースごと: 同時送信は全体の半分まで
MAX_TENANT_CONCURRENT_SENDS = 5
# 測定値の送信待ち: 無料プランのセンサー 10 個が、1 秒ごとの値を 1 分ぶんまとめて送っても収まる数
MAX_TENANT_PENDING_READINGS = 600
# アラームの送信待ち: アラームは状態が変わったときだけなので、センサーごとに 10 件
MAX_TENANT_PENDING_ALARMS = 100


def _new_gate(label: str, tenant_pending: int) -> SendGate:
    return SendGate(
        label,
        max_concurrent=MAX_CONCURRENT_SENDS,
        max_pending=MAX_PENDING_SENDS,
        tenant_concurrent=MAX_TENANT_CONCURRENT_SENDS,
        tenant_pending=tenant_pending,
    )


reading_gate = _new_gate("reading webhook", MAX_TENANT_PENDING_READINGS)
alarm_gate = _new_gate("alarm webhook", MAX_TENANT_PENDING_ALARMS)
_client: httpx.AsyncClient | None = None


class UnsafeWebhookUrl(ValueError):
    """Webhook送信先として許可できないURL（理由は例外メッセージに入る）。

    API の登録時は、この例外を 400 のエラーとして利用者に返す。
    """


def _addresses_for_host(host: str) -> list[str]:
    """ホスト名（またはIPリテラル）をIPアドレスの一覧に解決する。

    ホスト名が複数の IP を持つ場合は、そのすべてを返す（どれか1つでも内部なら拒否するため）。
    ブロッキング呼び出し（DNS を引くので、イベントループでは直接呼ばない）。
    """
    return [str(info[4][0]) for info in socket.getaddrinfo(host, None)]


def _is_public_address(address: str) -> bool:
    """IP アドレスが、インターネット上の公開アドレスかどうか。"""
    ip = ipaddress.ip_address(address)
    # ::ffff:127.0.0.1 のようなIPv4射影アドレスは中身のIPv4で判定する
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    # is_global はループバック・プライベート・リンクローカル・共有アドレス(100.64/10)等を除外する
    return ip.is_global


def check_webhook_url(url: str) -> None:
    """送信先として安全か検証する。ブロッキング呼び出し（DNS解決を含む）。

    WEBHOOK_ALLOW_PRIVATE_NETWORKS=true のときは社内LANへの送信を許可する
    （自己ホストで社内の自動化基盤を使う場合の例外。httpも許可される）。
    """
    parsed = urlparse(url)
    host = parsed.hostname
    if not host:
        raise UnsafeWebhookUrl("URLにホスト名がありません")

    if settings.webhook_allow_private_networks:
        if parsed.scheme not in ("http", "https"):
            raise UnsafeWebhookUrl("http または https のURLを指定してください")
        return

    if parsed.scheme != "https":
        raise UnsafeWebhookUrl("https のURLを指定してください")

    try:
        addresses = _addresses_for_host(host)
    except socket.gaierror as error:
        raise UnsafeWebhookUrl("ホスト名を解決できません") from error

    if not addresses or not all(_is_public_address(address) for address in addresses):
        raise UnsafeWebhookUrl(
            "社内ネットワーク・ループバックなど公開されていない宛先は指定できません"
        )


async def assert_webhook_url_allowed(url: str) -> None:
    """check_webhook_url の非同期版。

    DNS の解決は時間がかかるので、イベントループを塞がないよう別スレッドで実行する。
    """
    await asyncio.to_thread(check_webhook_url, url)


def redact_url(url: str) -> str:
    """ログに出してよい形（スキーム + ホスト名だけ）にする。

    Discord や Zapier の URL は、パスやクエリそのものが認証情報（トークン）なので、
    ログには出さない。解析できない値は、中身を出さず固定の文字列にする。
    """
    try:
        parsed = urlparse(url)
        host = parsed.hostname
    except ValueError:
        return "<invalid url>"
    if not host or not parsed.scheme:
        return "<invalid url>"
    return f"{parsed.scheme}://{host}/..."


def describe_send_error(error: BaseException) -> str:
    """送信失敗の理由を、URL を含まない短い文字列にする。

    httpx の例外メッセージ（`... for url '...'`）やトレースバックは URL を含むので使わない。
    """
    if isinstance(error, httpx.HTTPStatusError):
        return f"HTTP {error.response.status_code}"
    if isinstance(error, UnsafeWebhookUrl):
        return f"unsafe url ({error})"
    return type(error).__name__


def _get_client() -> httpx.AsyncClient:
    """送信に使う共有のクライアント（接続を使い回す）。閉じられていれば作り直す。"""
    global _client
    if _client is None or _client.is_closed:
        _client = httpx.AsyncClient(
            timeout=10.0,
            # 公開URLから内部へ転送されるのを防ぐため、リダイレクトは追わない
            follow_redirects=False,
            # 測定値とアラームは別々の枠なので、接続は 2 つ分
            limits=httpx.Limits(max_connections=MAX_CONCURRENT_SENDS * 2),
        )
    return _client


async def close_client() -> None:
    """共有のクライアントを閉じる（app/main.py の start_and_stop の終了時に呼ぶ）。"""
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


async def send_webhook(
    url: str, payload: dict[str, Any], *, tenant: UUID | None = None
) -> None:
    """購読先の URL へ、イベントの内容（payload）を JSON で送る。

    tenant はワークスペースの ID（self-hosted は None）。再試行はしない（失敗はログに残すだけ）。
    送信前に、もう一度 URL を検証する。同時に送る数と送信待ちの数の上限（app/send_gate.py）を
    超えた分は、送らずに捨てる。
    """
    gate = alarm_gate if payload.get("event") == "alarm.triggered" else reading_gate
    try:
        async with gate.slot(tenant) as admitted:
            if not admitted:
                return
            # 登録後に宛先が内部を指すよう変わった場合に備え、送信直前にも検証する
            await assert_webhook_url_allowed(url)
            response = await _get_client().post(url, json=payload)
            response.raise_for_status()
    except Exception as error:
        # 通知失敗でingest/flushパイプラインを落とさない（send_alarm_discordと同方針）
        # 例外の本文・トレースバックは URL（秘密）を含み得るので出さない
        logger.warning(
            "failed to send webhook to %s: %s", redact_url(url), describe_send_error(error)
        )
