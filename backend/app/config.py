"""FactorEye バックエンド設定。環境変数または .env から読み込む（.env.example 参照）。

使い方: 各項目は、同じ名前の環境変数（大文字、例: database_url → DATABASE_URL）で上書きできる。
値は起動時に1回だけ読まれ、`settings` という1つのオブジェクトとして全体で共有される。

【誰が使うか】他のファイルが `from app.config import settings` と書いて、`settings.database_url`
のように読む。設定を変えるには、環境変数（docker-compose.yml の environment や .env）を変える。
"""
import os
from enum import StrEnum
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# 配布物に書かれている既定の秘密値（本番では使えない）
DEFAULT_SECRET = "change-this-in-production"
# DB の接続の最大本数（DB_POOL_SIZE + DB_MAX_OVERFLOW）の上限。
# PostgreSQL の max_connections 100 から、管理用の 3 本と余裕を引いた数
DB_POOL_TOTAL_MAX = 90


def is_placeholder_secret(value: str) -> bool:
    """配布物のひな形の値（change-this-...・CHANGE_ME_...・__GENERATE__）か空かどうか。

    大小文字は区別しない。
    """
    text = value.strip().lower()
    return text == "" or text.startswith(("change-this", "change_me", "change-me", "__generate__"))


class AuthMode(StrEnum):
    """認証の動作モード。環境変数 AUTH_MODE で切り替える。

    self-hosted（disabled）と SaaS（multi_tenant）で、API の公開範囲や、データの分け方が変わる。
    """

    # self-hosted デフォルト: 認証なし（Phase 0 互換）
    DISABLED = "disabled"
    # クラウド版: JWT 必須、ワークスペース別データ分離
    MULTI_TENANT = "multi_tenant"


class IngestAuth(StrEnum):
    """self-hosted（AUTH_MODE=disabled）の取り込みの認証。環境変数 INGEST_AUTH で切り替える。

    SaaS（multi_tenant）では使わない（もともとヘッダー認証がなく、本文の ingestKey で識別する）。
    """

    # 既定: X-API-Key ヘッダーを INGEST_API_KEY と比べる（違えば 401）
    KEY = "key"
    # キーなしで受け付ける。誰でも、センサーの ingestKey を知っていれば値を書ける。
    # 取り込みの口を LAN などに限定した上で使う（機器にキーを入れない運用向け）
    OFF = "off"


class Settings(BaseSettings):
    """設定の一覧。型が違う値（例: 数値の項目に文字列）は、起動時にエラーになる。"""

    # extra="ignore": 配布版は、docker compose 用の項目（POSTGRES_PASSWORD など）も
    # 同じ .env に書くため、このアプリが使わない項目があっても、起動時にエラーにしない
    # 設定ファイルの場所。配布版は FACTOREYE_ENV_FILE で /app/config/.env を指す（ディレクトリごと
    # マウントする。ファイル 1 つのマウントだと、ホストで新しいファイルに置き換える編集をしたとき、
    # コンテナが古い実体を見続けてしまうため）。指定がなければ、作業ディレクトリの .env
    model_config = SettingsConfigDict(
        env_file=os.environ.get("FACTOREYE_ENV_FILE", ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    # 実行環境。"production" 以外（既定は development）では、
    # API の仕様書（/docs）と SQL のログを出す
    environment: str = "development"
    # PostgreSQL の接続先。形式: postgresql+asyncpg://ユーザー:パスワード@ホスト:ポート/DB名
    database_url: str = "postgresql+asyncpg://factoreye:password@localhost:5432/factoreye"
    # DB の接続プール（app/db/session.py）。通常に保つ本数と、混雑時に増やせる本数。
    # 最大 = 2 つの合計（既定 20 本）。PostgreSQL の max_connections（既定 100、うち 3 本は
    # 管理用）に収まるよう、合計は DB_POOL_TOTAL_MAX（90）本まで
    # （_check_db_pool_total が起動時に確かめる）
    db_pool_size: int = Field(default=10, ge=1, le=90)
    db_max_overflow: int = Field(default=10, ge=0, le=90)
    # self-hosted の取り込み用の共有キー（X-API-Key ヘッダーと比べる）。本番では必ず変える
    ingest_api_key: str = DEFAULT_SECRET
    # 取り込みの認証（IngestAuth を参照）。"off" にするとキーなしで受け付ける。既定は "key"
    ingest_auth: IngestAuth = IngestAuth.KEY
    # JWT（ログインのトークン）の署名に使う秘密の値。SaaS 版では必ず長い乱数に変える
    jwt_secret: str = DEFAULT_SECRET
    # 画面のアドレス。CORS で、この1つだけを許可する（ほかのサイトからの API 呼び出しを防ぐ）
    frontend_url: str = "http://localhost:3001"

    # 配布版（install/）の管理パスワードの bcrypt ハッシュ。設定画面から .env を変えるときに使う。
    # 空なら、画面からは変更できない（.env を直接編集する）。
    # .env には、$ を含むので単一引用符で囲んで書く
    admin_password_hash: str = ""

    # 認証モード（AuthMode を参照）。既定は self-hosted（認証なし）
    auth_mode: AuthMode = AuthMode.DISABLED
    # アクセストークンの有効期限（分）。短いほど安全だが、再ログインが増える
    jwt_access_expire_minutes: int = 15
    # リフレッシュトークンの有効期限（日）。これを過ぎると、再ログインが必要になる。
    # 使うたびに延びる（ローテーション）ので、毎日使う端末は再ログインが要らない。
    # パスワードを持たず、パスキーでログインし直す方式のため、長めの 180 日にしている
    jwt_refresh_expire_days: int = 180
    # パスキー（WebAuthn）の設定（SaaS 版）。パスキーはサイトのドメインに結び付くので、
    # 本番でドメインを変えると、全員が登録し直しになる。
    # 空のままなら、FRONTEND_URL の host（rp_id）と origin から決める
    # （本番は https://factoreye.hide23.link）
    webauthn_rp_id: str = ""
    # 画面の origin（スキーム + host[:port]）。空なら FRONTEND_URL から決める
    webauthn_origin: str = ""
    # パスキーの登録画面（OS のダイアログ）に出す、サービスの名前
    webauthn_rp_name: str = "FactorEye"
    # 確認メールを送る Resend の API キー（送信のみの権限で、factoreye 専用に作る）。
    # 空なら、メールを送る API は 503 を返す。.env にだけ置き、ログ・画面に出さない
    resend_api_key: SecretStr = SecretStr("")
    # メールの送信元（Resend で認証済みのドメインのアドレス）
    mail_from: str = "FactorEye <noreply@hide23.link>"
    # 1 日（UTC の日付）に送れる、一般の依頼（登録・再登録・ログインリンク）のメールの上限。
    # Resend の無料枠（1 日 100 通）に収めるための歯止め。0 以下は上限なし。
    # 管理者のリセットは数えない（上限の対象外）。UTC の日付は、日本時間の 9:00 に切り替わる
    email_daily_limit: int = 60
    # 運用者へ知らせる割合（%）。上限のこの割合に達したとき、1 日 1 回通知する
    # （上限に達したときも、別に 1 回）
    email_daily_warn_percent: int = Field(default=80, ge=1, le=100)
    # 運用者用の Discord Webhook の URL（メール送信数の通知先）。空なら通知しない。
    # .env にだけ置き、ログ・画面に出さない
    ops_discord_webhook_url: SecretStr = SecretStr("")
    # 管理者トークンはリフレッシュ不可（期限切れ後は再ログイン）。通常ユーザーより短く保つ
    admin_access_expire_minutes: int = 60
    # 管理者が利用者として閲覧するときのトークンの有効期限（分）。リフレッシュ不可。短く保つ
    impersonation_expire_minutes: int = 15
    # 管理者アカウントのテキストファイル（ID:bcryptハッシュ）。
    # 本番は docker-compose の volumes でホストの ./admin を差し込む
    admin_credentials_file: str = "admin/admins.txt"
    # 管理画面の「書き戻し」（控えが稼いだデータを本番に足す）が呼ぶ、復旧ツール（tools/recovery）の
    # 内部アドレスと Basic 認証。復旧ツールの RECOVERY_USERNAME / RECOVERY_PASSWORD と同じ値にする。
    # パスワードは .env にだけ置き、ログ・画面に出さない。url か password が空なら、機能は使えない
    failback_recovery_url: str = "http://recovery:8090"
    failback_recovery_username: str = "admin"
    failback_recovery_password: SecretStr = SecretStr("")
    # 復旧ツールの応答を待つ秒数（引き継ぎの取得・展開・試算を含むため長めにする）
    failback_timeout_seconds: float = Field(default=600, gt=0, le=900)
    # 取り込みのIP別レート制限（例: 100/minute）。"off" で解除（実機・負荷テスト用）
    ingest_rate_limit: str = "100/minute"
    # 未登録の ingestKey が来たとき、センサーを自動で作る（self-hosted だけ。SaaS では使えない）。
    # 既定は off（打ち間違いの ID が、黙ってゴミのセンサーを作らないため）。on にすると、
    # 機器がセンサーを画面で登録しなくても、送り始められる
    ingest_auto_create: bool = False
    # 自動で作ってよいセンサーの上限（センサー全体の数）。
    # LAN の誰かに大量に作られて、一覧が埋まるのを防ぐ
    ingest_auto_create_max_sensors: int = Field(default=100, ge=1, le=10000)
    # 取り込みの照合（機器のキー・センサー）を覚えておく秒数。0 でキャッシュを使わない。
    # 変更・失効の反映が、別のプロセスでは最大この秒数遅れる（app/ingest_cache.py）
    ingest_cache_seconds: float = Field(default=5.0, ge=0, le=300)
    # 機器が本文に付けた測定時刻（timestamp）を、測定値の時刻にする（self-hosted だけ）。
    # 既定は off（従来どおり、サーバーの受信時刻を使い、timestamp は無視する）。
    # on にすると、timestamp を付けた値は、その時刻で保存する（付けない値は、受信時刻のまま）。
    # 機器の時計が NTP などで合っていることが前提。1 秒サンプリングを溜めてまとめ送りする使い方向け
    ingest_device_time: bool = False
    # 1 秒ごとの測定値を残す日数。これより古い分は、1 分ごとの「件数・合計・最小・最大・最後の値」に
    # まとめて元の行を消す（self-hosted だけ。SaaS は今までの 14 日削除）。0 は何もしない（既定）。
    # 例: 7 → 直近 7 日は 1 秒のまま、それより古い分は 1 分にまとめる（app/rollup.py）
    readings_rollup_days: int = Field(default=0, ge=0, le=3650)
    # Webhook送信先に社内ネットワーク（プライベートIP・http）を許可する。既定は禁止（SSRF対策）。
    # 社内LANの自動化基盤（n8n等）へ送る自己ホスト利用者だけ true にする
    webhook_allow_private_networks: bool = False

    @field_validator("environment")
    @classmethod
    def _normalize_environment(cls, value: str) -> str:
        """"Production" や前後の空白で、本番の判定をすり抜けないよう、小文字にそろえる。"""
        return value.strip().lower()

    @field_validator("ingest_auth", mode="before")
    @classmethod
    def _normalize_ingest_auth(cls, value: object) -> object:
        """"OFF" や前後の空白でも設定が通るよう、小文字にそろえる（誤字は起動時にエラー）。"""
        return value.strip().lower() if isinstance(value, str) else value

    @property
    def passkey_rp_id(self) -> str:
        """パスキーの rp_id（サイトのドメイン）。WEBAUTHN_RP_ID が空なら、FRONTEND_URL の host。"""
        return self.webauthn_rp_id or (urlsplit(self.frontend_url).hostname or "localhost")

    @property
    def passkey_origin(self) -> str:
        """パスキーを受け付ける origin（スキーム + host[:port]）。空なら FRONTEND_URL から作る。"""
        if self.webauthn_origin:
            return self.webauthn_origin.rstrip("/")
        parts = urlsplit(self.frontend_url)
        return f"{parts.scheme}://{parts.netloc}"

    @model_validator(mode="after")
    def _reject_default_secrets_in_production(self) -> "Settings":
        """本番（ENVIRONMENT=production）で、公開されている既定の秘密値のまま起動させない。

        INGEST_API_KEY は self-hosted（disabled）で、JWT_SECRET は SaaS（multi_tenant）で使う。
        使わない側の値は検査しない（片方だけ変えた既存の構成を壊さないため）。
        self-hosted の JWT_SECRET がひな形の値のときは、起動は止めず、設定画面の許可証の署名に
        乱数を使う（app/api/runtime_settings.py）。
        INGEST_AUTH=off のときは、INGEST_API_KEY を使わないので検査しない。
        """
        if self.environment != "production":
            return self
        if self.auth_mode == AuthMode.MULTI_TENANT:
            used, name = self.jwt_secret, "JWT_SECRET"
        elif self.ingest_auth == IngestAuth.OFF:
            return self
        else:
            used, name = self.ingest_api_key, "INGEST_API_KEY"
        if is_placeholder_secret(used):
            raise ValueError(
                f"{name} が既定値（または CHANGE_ME などのひな形の値）のままです。"
                "ENVIRONMENT=production では必ず変更してください"
            )
        return self

    @model_validator(mode="after")
    def _check_db_pool_total(self) -> "Settings":
        """DB_POOL_SIZE + DB_MAX_OVERFLOW（接続の最大本数）が、PostgreSQL の上限に収まるか確かめる。

        PostgreSQL の max_connections は既定 100 本で、うち 3 本は管理用に空けてある。
        超えると、混雑したときに新しい接続が「too many clients」で断られ、500 エラーになる。
        """
        total = self.db_pool_size + self.db_max_overflow
        if total > DB_POOL_TOTAL_MAX:
            raise ValueError(
                f"DB_POOL_SIZE + DB_MAX_OVERFLOW の合計は {DB_POOL_TOTAL_MAX} 以下に"
                f"してください（今は {total}）。PostgreSQL の max_connections（既定 100）"
                "を超えないための上限です"
            )
        return self

    @property
    def ingest_auto_create_active(self) -> bool:
        """未登録の ingestKey のセンサーを、自動で作るか。
        self-hosted で INGEST_AUTO_CREATE=on のときだけ True。

        SaaS では、ingestKey だけでは、どのワークスペースに作るかが決まらないので、
        使えない（常に False）。
        """
        return self.ingest_auto_create and self.auth_mode != AuthMode.MULTI_TENANT

    @property
    def ingest_device_time_active(self) -> bool:
        """測定時刻を機器のものにするか。INGEST_DEVICE_TIME=on のときだけ True。

        self-hosted と SaaS で同じ API を使えるように、SaaS でも同じ規則にする。
        時刻の範囲（未来 10 秒・過去 30 日まで）が、他の利用者の時計の狂いを抑える。
        """
        return self.ingest_device_time

    @property
    def ingest_requires_key(self) -> bool:
        """取り込みで X-API-Key を確かめるか。self-hosted で INGEST_AUTH=key のときだけ True。"""
        return self.auth_mode != AuthMode.MULTI_TENANT and self.ingest_auth == IngestAuth.KEY

    @property
    def debug(self) -> bool:
        """開発用の表示（API の仕様書、SQL のログ）を出すかどうか。production 以外で True。"""
        return self.environment != "production"


# アプリ全体で使う設定の実体。import するだけで、環境変数（と .env）から読み込まれる
settings = Settings()
