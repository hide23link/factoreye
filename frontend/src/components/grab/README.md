# つかむ操作の共通部品

見本 `ecopower/docs/mockups/ui-direct-v4.html` の操作を React にしたもの。`GrabLayer`（札の影・片付け・「選びました」の案内）は `main.tsx` に 1 つ置いてある。画面では置かない（テストでは一緒に描く）。

## 部品

| 使うもの | 何をするか |
|---|---|
| `Chip` | つかめる札。`payload={{kind, id, label}}` |
| `Tray` / `TrayRow` | 画面の下の棚と、横に流れる行 |
| `useDropTarget` | 置き先にする（`lib/grab/use-drop-target`） |
| `useGrabSource` | 札の形でない所（部品の帯、行）をつかめるようにする |
| `Dial` / `ChoiceDial` | 数字・選択肢のつまみ |
| `Rail` | 一本の帯（しきい値、時間帯、休憩、期間） |
| `SlideSwitch` | 2〜4 個の切り替え |
| `PullConfirm` | 右へ引いて確定 |
| `useSwipe` | 横に払う |
| `useTextPopup` | その場の名前入力（IME 対応） |
| `useKnobDrag` | 自前の丸いつまみ（SVG の `<g>` も可） |

## 置く

```tsx
const drop = useDropTarget({
  accepts: (payload) => payload.kind === "sensor" && (full ? "線は 8 本までです" : true), // 文字列=置けない理由
  onDrop: (payload, { point, rect }) => add(payload.id),
});
return <div {...drop.props} className={`rounded border ${drop.className}`}>…</div>;

<Tray>
  <TrayRow title="センサー">
    <Chip payload={{ kind: "sensor", id: "s1", label: "炉の温度" }} />
  </TrayRow>
</Tray>

// 部品に付いている札: data-grab-own の枠の外で離すと外れる。下の片付けは onRemove
<div data-grab-own>
  <Chip attached payload={…} onDragOut={detach} onRemove={remove} onMove={(step) => reorder(step)} onTap={rename} />
</div>
```

- 操作: 引き上げて置く／押して選ぶ→置き先を押す／Tab・Space で選び、置き先で Enter／Delete で `onRemove`（無ければ `onDragOut`）／矢印で `onMove`。`onTap` があると、押すと `onTap`、選ぶのは Space。
- 並びの何番目に入れるか: 並びの子に `data-grab-item={id}`（`Chip` は `itemId`）を付け、`insertIndexAt(container, point, 運んでいる id)`（`lib/grab/targets`）。
- `useGrabSource` と `useDropTarget` は、別の要素に付ける（どちらも `onKeyDown`・`tabIndex` を持つ）。
- react-grid-layout の部品の中の札・つまみは、`widget-no-drag` を付けた要素で包む。
- 自前で動かす物（格子の部品など）を片付けへ: `showBin()` → 離したとき `isOverBin(point)` → `hideBin()`（`lib/grab/store`）。
- 「見る」の間は `disabled`。

## つまみ

`onChange` は離したとき・キーを押したときに 1 回だけ呼ぶ（API の保存はここ）。動かしている途中は `Dial` の `onPreview`。

```tsx
<Dial label="小数の桁" value={decimals} min={0} max={3} onChange={setDecimals} allowEmpty emptyText="自動" inStrip />
<ChoiceDial label="まとめ方" value={agg} options={[{ value: "avg", label: "平均" }]} onChange={setAgg} />
<Rail label="しきい値" min={0} max={100} step={1} needle={now}
  knobs={[{ id: "hi1", label: "注意", value: 75, tone: "warn", onChange: setWarn, ...betweenNeighbors([75, 90], 0) }]} />
<SlideSwitch label="表示" value={mode} options={[{ value: "view", label: "見る" }, { value: "edit", label: "直す" }]} onChange={setMode} />
<PullConfirm label="右へ引いて保存" onConfirm={save} />

const swipe = useSwipe({ onLeft: next, onRight: previous });   // <div {...swipe} tabIndex={0}>
const { ask, popup } = useTextPopup();                          // 画面に {popup} を置く
ask({ label: "部品の名前", value: title, point: { x: event.clientX, y: event.clientY }, onDone: rename });
```

つまみの `caption` で、上の文字を差し替え・非表示（null）にできる（2 つのつまみが近いと重なる帯で使う）。

未設定（null）のしきい値は、`Rail` につまみを出さない（札を置いて追加する）。

## テスト

jsdom には指の下の要素と大きさが無いので、`src/test/grab.ts` の `drag`・`pointAt`・`setBox`・`resetGrab` を使う。
