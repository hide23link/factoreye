#!/usr/bin/env bash
# 本番の自動デプロイ（サーバーが、GitHub の main を 1 分ごとに見に行く方式）。
#
# 使い方: systemd のタイマー（factoreye-deploy.timer）が、1 分ごとに実行する。手で実行してもよい。
#   /opt/factoreye/infra/cloud/deploy-pull.sh
#
# 流れ: GitHub から最新を取得 → 前回デプロイした版から変わっていて、本番に関係するファイル
#       （backend/・frontend/・infra/cloud/・docker-compose.cloud.yml）が変わっていれば、作り直す。
#       それ以外（文書だけの変更など）は、コードを更新するだけ。
#
# 作り直す範囲（変わったものだけ。2026-11-07 から）:
#   - backend/ だけ・frontend/ だけの変更 → そのサービスだけ（`up -d --build --no-deps backend` など）
#   - infra/cloud/（DB のイメージなど）や docker-compose.cloud.yml の変更 → 全部（`up -d --build`）
#   - infra/cloud/Caddyfile の変更 → 文法を確かめてから、caddy だけを作り直す
#     （ファイルをそのまま見せているだけなので、`up -d` では中身の変更に気づかず、古い設定のまま動き続ける）
#   理由: 全部を作り直すと、画面だけの変更でも DB のイメージを組み立て直す。元の postgres:15 が
#   ビルドの一時保存から消えていると新しい版を取り直し、DB のコンテナが作り直されて数秒止まる
#   （2026-11-07 16:51 JST に、frontend だけの変更で約 7 秒止まった）。
#
# なぜこの方式か: 以前は、本番サーバーに GitHub の自己ホスト型ランナーを置いていた。リポジトリを公開すると、
#   外部の人の PR の中身が、ランナー経由で本番サーバー上で実行される恐れがある（GitHub も公開リポジトリでの
#   使用を非推奨としている）。この方式は、サーバーから外へ見に行くだけで、外から入る口を開けない。
#   SSH の経路は、2026-10-06 のセキュリティ対応で閉じたので、戻さない。
#   （2026-11-03 に、自己ホスト型ランナー＋ deploy-cloud.yml から、この方式へ切り替えた）
#
# 守っていること:
#   - fast-forward だけで更新する。本番のコードが手元で書き換えられていたら、上書きせずに止まる（exit 1）
#   - デプロイの成功を記録する（.deployed）。失敗したら記録せず、次の回に、同じ版をもう一度試す
#   - 同時に 2 つは動かさない（ロック）
#   - main に入るのは、リポジトリの管理者が許可した変更だけ（ブランチ保護で担保する）
#
# 環境変数（通常は不要）: APP_DIR（既定 /opt/factoreye）、DEPLOY_BRANCH（main）、COMPOSE_FILE（docker-compose.cloud.yml）
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/factoreye}"
BRANCH="${DEPLOY_BRANCH:-main}"
COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.cloud.yml}"
# これらのファイルが変わったときだけ、作り直す
WATCHED_PATHS='^(backend/|frontend/|infra/cloud/|docker-compose\.cloud\.yml$)'

# ログの時刻は日本時間（JST）にする
log() { echo "[$(TZ=Asia/Tokyo date '+%Y-%m-%d %H:%M:%S') JST] $*"; }

cd "$APP_DIR"

# 同時に 2 回動かさない（長いビルドの途中に、次の回が始まらないように）。
# ファイルのロック（flock）は、プロセスが終わると OS が外すので、強制終了や電源断のあとに残らない
# （ファイル自体は残ってよい）。flock コマンドは macOS に無いので、同じ操作を perl で呼ぶ
command -v perl >/dev/null || { log "エラー: perl がありません（ロックに使います）"; exit 1; }
exec 9>"$APP_DIR/.deploy.flock"
if ! perl -MFcntl=:flock -e 'open(my $fh, ">&=", 9) or die; flock($fh, LOCK_EX | LOCK_NB) or exit 1'; then
  log "前回のデプロイがまだ動いています。今回は何もしません"
  exit 0
fi

git fetch --quiet origin "$BRANCH"
latest="$(git rev-parse "origin/$BRANCH")"

# 前回デプロイした版。記録が無い（初回）なら、今のコードが動いているものとして、そこから始める
STATE_FILE="$APP_DIR/.deployed"
if [ ! -f "$STATE_FILE" ]; then
  git rev-parse HEAD > "$STATE_FILE"
  log "初回: 今の版 $(cut -c1-7 "$STATE_FILE") を、デプロイ済みとして記録しました"
fi
deployed="$(cat "$STATE_FILE")"

if [ "$deployed" = "$latest" ]; then
  exit 0
fi

# fast-forward だけ。手元で書き換えられている・履歴が食い違っているときは、上書きせずに止まる
if ! git merge --ff-only --quiet "origin/$BRANCH"; then
  log "エラー: fast-forward できません（本番のコードが手元で変更されているか、履歴が食い違っています）。デプロイしません"
  exit 1
fi

changed="$(git diff --name-only "$deployed" "$latest")"
if grep -Eq "$WATCHED_PATHS" <<<"$changed"; then
  log "デプロイします: $(echo "$deployed" | cut -c1-7) → $(echo "$latest" | cut -c1-7)"
  caddyfile='infra/cloud/Caddyfile'
  if grep -qx "$caddyfile" <<<"$changed"; then
    # 書き間違いのある設定で作り直すと画面が止まるので、先に確かめる（だめなら、ここで止まる）
    docker compose -f "$COMPOSE_FILE" run --rm --no-deps -T caddy caddy validate --config /etc/caddy/Caddyfile
  fi
  others="$(grep -vx "$caddyfile" <<<"$changed" || true)"
  if grep -Eq '^(infra/cloud/|docker-compose\.cloud\.yml$)' <<<"$others"; then
    # 構成・DB のイメージが変わった: 全部を作り直す
    docker compose -f "$COMPOSE_FILE" up -d --build
  else
    # backend/・frontend/ だけが変わった: 変わったサービスだけを作り直す（DB には触れない）
    services=()
    grep -q '^backend/' <<<"$changed" && services+=(backend)
    grep -q '^frontend/' <<<"$changed" && services+=(frontend)
    # サービス名が空だと全部が対象になるので、あるときだけ実行する
    if [ "${#services[@]}" -gt 0 ]; then
      log "作り直すサービス: ${services[*]}"
      docker compose -f "$COMPOSE_FILE" up -d --build --no-deps "${services[@]}"
    fi
  fi
  if grep -qx "$caddyfile" <<<"$changed"; then
    log "Caddy の設定が変わったので、caddy を作り直します"
    docker compose -f "$COMPOSE_FILE" up -d --force-recreate --no-deps caddy
  fi
  log "デプロイが終わりました"
else
  log "本番に関係するファイルの変更はありません。コードだけ更新しました: $(echo "$latest" | cut -c1-7)"
fi

# 成功したときだけ記録する（失敗したら、次の回にもう一度試す）
echo "$latest" > "$STATE_FILE"
