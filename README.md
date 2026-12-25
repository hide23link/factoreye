# FactorEye

FactorEye は、工場の設備の状態を見える化する OSS です。既存の PC と安価なセンサーだけで使えます。

センサー（ESP32 や Raspberry Pi など）から送られる値を受信し、蓄積し、ダッシュボードにグラフで表示します。しきい値を超えたら、Discord や Webhook で知らせます。

<p>
  <img src="docs/images/dashboard.png" alt="ダッシュボード（パソコン）" width="74%">
  <img src="docs/images/dashboard-mobile.png" alt="ダッシュボード（スマホ）" width="22%">
</p>

*画面は v1.1.0 のものです。値は実機のセンサー（ATOM Lite ＋ ENV ユニット）、センサーとダッシュボードの名前は例です*

## 簡単、でも自由に見える

- **すぐ見える**: センサー値を `POST /api/ingest/readings` で送るだけで、グラフになります。
- **自由に並べる**: グラフ・計器・メーター・状態の帯・アラーム一覧・生産数などを、ダッシュボードに好きに配置できます。スマホには専用の画面があります。
- **読みやすいグラフ**: 暗い操作室風の画面（明るい画面にも切り替え可）。ドラッグで拡大、時刻の軸のドラッグで移動、全グラフでカーソルが連動します。全画面表示や CSV の保存もできます。
- **ラインを見る**: 生産ラインの工程と号機を登録すると、状態（停止・遅れ・通信なし）、生産数、直ごとの停止の履歴を部品で表示します。
- **知らせる**: 上限・下限（軽故障・重故障）のしきい値で、Discord と Webhook（Zapier / Make / n8n など）に通知します。

## 使い方は簡単

Ubuntu・Debian・Raspberry Pi OS（64bit）で、次の 1 行を実行します。Docker が無ければ自動で入れます。

```bash
curl -fsSL https://raw.githubusercontent.com/hide23link/factoreye/main/install/install.sh | sudo bash
```

公開済みの最新の版（[リリース](https://github.com/hide23link/factoreye/releases)）が入ります。この README と仕様書は `main` の内容で、まだ公開版に入っていない機能（ラインの登録、スマホ専用の画面など）も含みます。公開版との違いは[変更履歴](CHANGELOG.md)の Unreleased を見てください。

1. 表示された URL をブラウザで開く（管理パスワードは一度しか出ないので控える）
2. 左のメニューの「セットアップガイド」（スマホは下のメニューの「使い方」）に沿って、センサーを登録する
3. センサー側に [`clients/`](clients/) のライブラリかサンプルをコピーして、値を送る

Mac / Windows（Docker Desktop）や、設定・更新・削除の方法は [`install/README.md`](install/README.md) を参照してください。

> 配布版は http です。インターネットから使う場合は、Caddy や Cloudflare Tunnel などで https にしてください。

## ドキュメント

[仕様書](docs/architecture.md) ・ [変更履歴](CHANGELOG.md) ・ [機器キー](docs/device-keys.md) ・ [開発環境](docs/development.md) ・ [コントリビューション](CONTRIBUTING.md) ・ [セキュリティ](SECURITY.md)

## ライセンス

[MIT License](LICENSE)
