import { useEffect, useState } from "react";
import { elapsedText } from "../utils/time";

/** 시작 시각부터 지금까지 지난 시간. 1초마다 이 글자만 다시 그린다. */
export function Elapsed({ since }: { since: string | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return <span style={{ fontVariantNumeric: "tabular-nums" }}>{elapsedText(since, now)}</span>;
}
