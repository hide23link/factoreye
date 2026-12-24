/**
 * 奥の画面の中身を、種類（pages.ts）ごとに選ぶ。
 *
 * 【誰が使うか】PhoneApp。
 */
import type { Page } from "./pages";
import { Screen } from "./ui";

export function PageView({ page }: { page: Page }) {
  return <Screen title={page.name}>準備中</Screen>;
}
