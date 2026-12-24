/**
 * スマホの画面の「奥の画面」の種類と、それぞれが受け取る値。画面の中身は PageView が選ぶ。
 */
export type Page =
  | { name: "boards" | "boardMenu" | "time" | "add" | "sort" | "alarms" }
  | { name: "part"; id: string };
