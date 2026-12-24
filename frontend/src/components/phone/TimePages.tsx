/**
 * 期間を選ぶ画面: よく使う長さ・ほかの長さ・時間をずらす・日時の指定・自動で更新する間隔・今すぐ更新。
 * 期間は PC と同じ useTimeRangeStore（画面のすべてのグラフに効く）。
 *
 * 【誰が使うか】PageView。
 */
import { useState } from "react";

import { useDashboardTools } from "../../hooks/useDashboardTools";
import { describeDuration } from "../../lib/graph-period";
import { availableRefreshChoices } from "../../lib/refresh-interval";
import { customRange, maxRangeForBuild, nowRange, panRange, resolveRange, toLocalInput, zoomRange, type TimeRange } from "../../lib/timeRange";
import { useEditorStore } from "../../store/useEditorStore";
import { useRefreshStore } from "../../store/useRefreshStore";
import { useTimeRangeStore } from "../../store/useTimeRangeStore";
import { go, home } from "./nav";
import { periodText } from "./period-text";
import { Button, Choices, ErrorText, Field, Head, INPUT, Say, Screen, Stack } from "./ui";

const IS_MULTI_TENANT = import.meta.env.VITE_AUTH_MODE === "multi_tenant";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** ボタンで並べる長さと、選択欄のほかの長さ */
const MAIN = [10 * MINUTE, HOUR, 6 * HOUR, DAY, 2 * DAY, 7 * DAY];
const OTHERS = [5 * MINUTE, 30 * MINUTE, 3 * HOUR, 12 * HOUR, 14 * DAY, 30 * DAY];

export function TimePage() {
  const range = useTimeRangeStore((s) => s.range);
  const setRange = useTimeRangeStore((s) => s.setRange);
  const refreshChoice = useRefreshStore((s) => s.choice);
  const setRefreshChoice = useRefreshStore((s) => s.setChoice);
  const tools = useDashboardTools(() => undefined);
  const max = maxRangeForBuild();
  const main = MAIN.filter((durationMs) => durationMs <= max);
  const others = OTHERS.filter((durationMs) => durationMs <= max);
  const chosen = range.mode === "relative" ? range.durationMs : null;
  const atNow = range.mode === "relative";

  const choose = (durationMs: number) => {
    const next: TimeRange = { mode: "relative", durationMs };
    setRange(next);
    home();
    useEditorStore.getState().showToast(`${periodText(next)}にしました`);
  };
  const shiftRange = (direction: -1 | 1) => setRange(panRange(range, direction, Date.now(), max));
  const zoom = (factor: number) => setRange(zoomRange(range, factor, Date.now(), max));

  return (
    <Screen title="どのくらいの期間を見ますか？">
      <Say>いま：{periodText(range)}</Say>
      <div className="mb-2 grid grid-cols-3 gap-2">
        {main.map((durationMs) => (
          <Button key={durationMs} tone={chosen === durationMs ? "on" : "plain"} pressed={chosen === durationMs} onClick={() => choose(durationMs)}>
            {describeDuration(durationMs)}
          </Button>
        ))}
      </div>
      <Field label="ほかの長さ">
        <select aria-label="ほかの長さ" value={others.find((durationMs) => durationMs === chosen) ?? ""} onChange={(event) => event.target.value && choose(Number(event.target.value))} className={INPUT}>
          <option value="">選ぶ…</option>
          {others.map((durationMs) => (
            <option key={durationMs} value={durationMs}>
              {describeDuration(durationMs)}
            </option>
          ))}
        </select>
      </Field>
      <Head>時間をずらす</Head>
      <div className="mb-2 grid grid-cols-2 gap-2">
        <Button onClick={() => shiftRange(-1)}>◀ もっと前</Button>
        <Button disabled={atNow} onClick={() => shiftRange(1)}>
          後ろへ ▶
        </Button>
        <Button onClick={() => zoom(0.5)}>＋ 拡大（短く）</Button>
        <Button onClick={() => zoom(2)}>− 縮小（長く）</Button>
      </div>
      <Stack>
        <Button
          onClick={() => {
            setRange(nowRange(range, Date.now()));
            home();
          }}
        >
          今に戻る
        </Button>
        <Button onClick={() => go({ name: "date" })}>日時を指定する</Button>
      </Stack>
      <Choices label="自動で更新する間隔" options={availableRefreshChoices(IS_MULTI_TENANT)} value={refreshChoice} onChange={setRefreshChoice} />
      <Stack>
        <Button onClick={() => tools.run("refresh")}>⟳ 今すぐ更新</Button>
      </Stack>
    </Screen>
  );
}

export function DatePage() {
  const range = useTimeRangeStore((s) => s.range);
  const setRange = useTimeRangeStore((s) => s.setRange);
  const [bounds] = useState(() => resolveRange(range, Date.now()));
  const [from, setFrom] = useState(() => toLocalInput(bounds.from));
  const [to, setTo] = useState(() => toLocalInput(bounds.to));
  const [error, setError] = useState<string | null>(null);
  const apply = () => {
    const result = customRange(new Date(from).getTime(), new Date(to).getTime(), maxRangeForBuild());
    if ("error" in result) return setError(result.error);
    setRange(result.range);
    home();
  };
  return (
    <Screen title="日時を指定する">
      <Field label="始まり">
        <input type="datetime-local" aria-label="始まり" value={from} onChange={(event) => setFrom(event.target.value)} className={INPUT} />
      </Field>
      <Field label="終わり">
        <input type="datetime-local" aria-label="終わり" value={to} onChange={(event) => setTo(event.target.value)} className={INPUT} />
      </Field>
      <ErrorText>{error}</ErrorText>
      <Stack>
        <Button tone="primary" onClick={apply}>
          この期間を見る
        </Button>
      </Stack>
    </Screen>
  );
}
