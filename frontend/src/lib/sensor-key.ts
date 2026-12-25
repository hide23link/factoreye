// SaaS では受信キー（ingestKey）だけで測定値を送れるので、画面が提案するキーは推測できない値にする。
// 時刻から作ると、登録した時期の見当がつけば、順に試して当てられる。
// crypto.randomUUID は http（LAN の配布版）で使えないため、getRandomValues を使う。

function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export const newSensorIngestKey = () => `sensor-${randomSuffix()}`;

export const newDemoIngestKey = () => `demo-sensor-${randomSuffix()}`;
