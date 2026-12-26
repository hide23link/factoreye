# ソースから動かす構成を、インターネットに公開する（Cloudflare Tunnel）

リポジトリを clone して `docker compose` でビルドする構成向けです。画面と API を、同じドメインで公開します（クラウド版と同じ形で、Caddy が振り分けます）。1 行のインストール（配布版）を使う場合は、[`install/README.md`](../../install/README.md#インターネットへの公開) を見てください。

## 先に守ること

self-hosted の API は、取り込み以外に認証がありません。**公開ドメインの全パスに Cloudflare Access をかけてください。** Bypass は作りません。Access が唯一の認証になります。設定を誤ると、センサー・測定値・通知設定（Webhook URL）・全データの書き出しが、誰にでも見えます。

## 起動

`.env` に `DOMAIN=<公開ドメイン>`、長い乱数の `INGEST_API_KEY` と `JWT_SECRET` を書いてから、実行します。

```bash
LAN_INGEST_BIND=<このホストの LAN の IP> docker compose \
  -f docker-compose.yml -f docker-compose.oss-public.yml \
  -f infra/lan-ingest/docker-compose.lan-ingest.yml up -d --build
```

- Cloudflare Tunnel の向き先は `http://localhost:8080`（Caddy）です
- 公開する前に、ログインしていないブラウザで `https://<公開ドメイン>/api/sensors` を開き、Access のログイン画面になることを確かめます

## 公開側で使えないもの

- **機器の取り込み（`/api/ingest*`）は 404 です。** 機器は LAN の中の窓口（`http://<このホストの LAN の IP>:8001/api/ingest/readings`、[`infra/lan-ingest/`](../lan-ingest/README.md)）へ送ります
- **画面の「データ移行」の取り込みは使えません**（全データを書き換えられるため）。ホストで `python -m app.migrate_saas_to_oss` を使います
