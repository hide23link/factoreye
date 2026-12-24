/**
 * 種類を選ぶ場所で出す、見本の画像と短い説明。
 * 画像は public/widget-previews/<画面の明るさ>/<名前>.jpg。撮り直しは scripts/widget-previews.mjs。
 *
 * 【誰が使うか】components/editor/PreviewTip と、それを使う部品。
 */
import type { WidgetType } from "../types";
import type { GraphKind } from "./graph-settings";
import { widgetKind, widgetLabel } from "./widget-catalog";

export interface Preview {
  /** 画像の名前（拡張子なし） */
  image: string;
  title: string;
  text: string;
}

export function previewImageUrl(image: string): string {
  const theme = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  return `${import.meta.env.BASE_URL}widget-previews/${theme}/${image}.jpg`;
}

export function widgetPreview(type: WidgetType): Preview {
  return { image: type, title: widgetLabel(type), text: widgetKind(type)?.description ?? "" };
}

const GRAPH_TEXT: Record<GraphKind, string> = {
  line: "値を直線で結びます。ふつうはこれです。",
  smooth: "角を丸めて結びます。温度のようにゆっくり変わる値向き。",
  step: "次の値まで水平に保ちます。設定値の切り替わり向き。",
  area: "線の下を塗ります。量の大きさが目立ちます。",
  bar: "区間ごとの値を棒で並べます。",
  areaStack: "値を上に積みます。合計の推移が分かります。",
  areaPercent: "全体を 100% にして、割合の変化を見ます。",
  barStack: "区間ごとの合計と内訳を見ます。",
  barPercent: "区間ごとの内訳の割合を比べます。",
};

export function graphPreview(kind: GraphKind, title: string): Preview {
  return { image: `graph-${kind}`, title, text: GRAPH_TEXT[kind] };
}
