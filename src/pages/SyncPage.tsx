import type { GuideConfig } from "@common/components/GuideTour";
import { BaseTable, type TableColumn } from "@common/components/BaseTable";
import { Button } from "@common/components/Button";
import { TableBlock } from "@common/components/TableBlock";
import { TableEmptyState } from "@common/components/TableEmptyState";
import { useFeatures } from "@common/hooks/useFeatures";
import { useThemeStore } from "@common/stores/themeStore";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { Card } from "../components/Card";
import { ConfirmModal } from "../components/ConfirmModal";
import { PageShell } from "../components/PageShell";
import { StatusBadge } from "../components/StatusBadge";
import { TypeBadge } from "../components/TypeBadge";
import { DIFF_KIND, GROUP_LABEL } from "../constants";
import { BUILD_APP, BuildFeature } from "../features";
import { applySync, getSyncDiff } from "../services/buildService";
import type { ApplyResult, DiffItem, ProjectRef, SyncDiff } from "../types/build";
import { loadFailText } from "../utils/error";
import { changeText, diffDeps, isSelectable, itemKey, refName, toApplyItems } from "../utils/ruleDiff";

const SYNC_GUIDE: GuideConfig = {
  id: "build/sync",
  steps: [
    { target: "sync-compare", title: "GitLab 과 비교", body: "각 프로젝트 master 의 CMakeLists(Thirdparty 는 토픽)를 다시 읽어 지금 등록된 것과 다른 점을 찾습니다. 프로젝트가 많아 조금 걸립니다." },
    { target: "sync-table", title: "다른 점", body: "줄마다 지금 등록된 값과 GitLab 값을 나란히 보여 줍니다. 의존은 더해지는 것(+)과 빠지는 것(−)을 따로 표시합니다. \"확인 필요\"는 반영할 수 없고 이유만 보여 줍니다." },
    { target: "sync-apply", title: "반영", body: "반영할 줄을 체크하고 누릅니다. 저절로 반영되는 것은 없습니다. 반영하면 AutoFlow 가 다음 릴리스부터 그 내용으로 연쇄 빌드합니다." },
  ],
};

/** 의존 이름들. tone 이 있으면 앞에 +/− 를 붙여 색으로 구분 */
function Deps({ refs, mark }: { refs: ProjectRef[]; mark?: "added" | "removed" }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const color = mark === "added" ? c.success : mark === "removed" ? c.danger : c.text;
  return (
    <>
      {refs.map((r) => (
        <span
          key={r.project_id}
          title={mark === "added" ? "반영하면 더해집니다" : mark === "removed" ? "반영하면 빠집니다" : undefined}
          style={{ color, fontWeight: mark ? 700 : 400, textDecoration: mark === "removed" ? "line-through" : undefined, whiteSpace: "nowrap" }}
        >
          {mark === "added" ? "+ " : mark === "removed" ? "− " : ""}
          {refName(r)}
        </span>
      ))}
    </>
  );
}

/** 한쪽 값(지금 룰 또는 GitLab): 유형 알약 + 의존 목록. 다른 쪽과 다른 의존만 표시한다 */
function Side({ item, which }: { item: DiffItem; which: "db" | "gitlab" }) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const side = item[which];
  if (!side) {
    const text = which === "db" ? "등록 안 됨" : item.kind === "delete" ? "GitLab 에 없음" : "읽지 못함";
    return <span style={{ color: c.textMuted }}>{text}</span>;
  }
  // 양쪽이 다 있을 때만 더해진 것 · 빠진 것을 가른다 (추가 · 삭제 줄은 한쪽뿐)
  const both = item.db !== null && item.gitlab !== null;
  const d = both ? diffDeps(item.db?.dependencies, item.gitlab?.dependencies) : null;
  return (
    <span style={{ display: "inline-flex", flexWrap: "wrap", gap: "4px 10px", alignItems: "center" }}>
      <TypeBadge type={side.project_type} />
      {side.dependencies.length === 0 && <span style={{ color: c.textMuted }}>의존 없음</span>}
      {d === null ? (
        <Deps refs={side.dependencies} />
      ) : which === "db" ? (
        <>
          <Deps refs={side.dependencies.filter((r) => !d.removed.includes(r))} />
          <Deps refs={d.removed} mark="removed" />
        </>
      ) : (
        <>
          <Deps refs={d.kept} />
          <Deps refs={d.added} mark="added" />
        </>
      )}
    </span>
  );
}

/** 프로젝트 등록 — GitLab master 와 DB 룰을 비교해 고른 줄만 반영한다. */
export function SyncPage() {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const { can, loaded } = useFeatures(BUILD_APP);
  const allowed = can(BuildFeature.RULE_SYNC);

  const [diff, setDiff] = useState<SyncDiff | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<ApplyResult | null>(null);

  const load = useCallback((refresh: boolean) => {
    setLoading(true);
    return getSyncDiff(refresh)
      .then((d) => {
        setDiff(d);
        setError(null);
        // 다시 읽은 뒤에도 남아 있는(같은 종류의) 줄만 체크를 유지한다
        const keys = new Set(d.items.filter(isSelectable).map(itemKey));
        setSelected((prev) => new Set([...prev].filter((k) => keys.has(k))));
      })
      .catch((e: unknown) => setError(loadFailText(e)))
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (allowed) void load(false);
  }, [allowed, load]);

  const items = diff?.items ?? [];
  const selectable = useMemo(() => items.filter(isSelectable), [items]);
  const chosen = useMemo(() => items.filter((i) => isSelectable(i) && selected.has(itemKey(i))), [items, selected]);
  const allOn = selectable.length > 0 && chosen.length === selectable.length;

  const toggle = (item: DiffItem) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const k = itemKey(item);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  if (loaded && !allowed) return <Navigate to="/runs" replace />;

  const wrap = { whiteSpace: "normal" as const, textAlign: "left" as const, padding: "8px 12px", verticalAlign: "top" as const };
  const columns: TableColumn<DiffItem>[] = [
    {
      key: "check",
      label: "반영",
      cellStyle: { padding: "8px 8px 8px 16px", verticalAlign: "top" },
      render: (i) =>
        isSelectable(i) ? (
          <input type="checkbox" aria-label={`${i.project_name} 반영`} checked={selected.has(itemKey(i))} onChange={() => toggle(i)} />
        ) : (
          <span title={i.reason ?? "반영할 수 없는 줄"} style={{ color: c.textMuted }}>
            -
          </span>
        ),
    },
    { key: "kind", label: "종류", cellStyle: { padding: "8px 12px", verticalAlign: "top" }, render: (i) => <StatusBadge meta={DIFF_KIND[i.kind]} /> },
    {
      key: "project",
      label: "프로젝트",
      cellStyle: { ...wrap, whiteSpace: "nowrap" },
      render: (i) => (
        <>
          <b style={{ fontWeight: 600 }}>{i.project_name}</b>
          {i.group && <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm }}> {GROUP_LABEL[i.group] ?? i.group}</span>}
        </>
      ),
    },
    { key: "db", label: "지금 등록", cellStyle: wrap, render: (i) => <Side item={i} which="db" /> },
    {
      key: "gitlab",
      label: "GitLab",
      cellStyle: wrap,
      render: (i) => (
        <span style={{ display: "inline-flex", flexDirection: "column", gap: "4px" }}>
          {(i.gitlab || i.kind !== "check") && <Side item={i} which="gitlab" />}
          {i.reason && <span style={{ color: i.kind === "check" ? c.warning : c.textMuted }}>{i.reason}</span>}
        </span>
      ),
    },
  ];

  return (
    <PageShell title="프로젝트 등록" guide={SYNC_GUIDE}>
      <Card>
        <div style={{ display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
          <Button data-guide="sync-compare" type="button" onClick={() => void load(true)} disabled={loading}>
            {loading ? "비교하는 중..." : "GitLab 과 비교"}
          </Button>
          <span style={{ flex: 1, minWidth: "260px", fontSize: theme.fontSize.sm, color: c.textMuted }}>
            연쇄 빌드에 넣을 프로젝트와 의존 관계를 GitLab 에서 읽어 등록합니다. 기준은 각 프로젝트 master 의 CMakeLists 입니다(Thirdparty 는 GitLab 토픽). 손으로 고치지 않고, 다른 점을 보고 골라서 반영합니다.
            {diff?.checked_at && (
              <>
                {" "}
                마지막 비교 <b style={{ color: c.text, fontWeight: 600 }}>{diff.checked_at}</b>
              </>
            )}
          </span>
          {selectable.length > 0 && (
            <>
              <Button type="button" variant="secondary" onClick={() => setSelected(allOn ? new Set() : new Set(selectable.map(itemKey)))}>
                {allOn ? "모두 풀기" : "모두 고르기"}
              </Button>
              <Button data-guide="sync-apply" type="button" onClick={() => setConfirming(true)} disabled={chosen.length === 0 || loading}>
                반영{chosen.length > 0 ? ` (${chosen.length})` : ""}
              </Button>
            </>
          )}
        </div>
      </Card>

      {result && (
        <Card
          title="반영 결과"
          right={
            <Button type="button" variant="secondary" onClick={() => setResult(null)}>
              닫기
            </Button>
          }
        >
          <div role="status" style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {result.applied.length > 0 && (
              <span>
                <b style={{ color: c.success }}>반영함 {result.applied.length}개</b> —{" "}
                {result.applied.map((a) => `${a.project_name}(${DIFF_KIND[a.kind].label})`).join(", ")}
              </span>
            )}
            {result.rejected.length > 0 && (
              <>
                <b style={{ color: c.danger }}>반영하지 못함 {result.rejected.length}개</b>
                <ul style={{ margin: 0, paddingLeft: "18px" }}>
                  {result.rejected.map((r) => (
                    <li key={`${r.project_id}:${r.kind}`}>
                      {r.project_name}({DIFF_KIND[r.kind].label}) — <span style={{ color: c.danger }}>{r.reason}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {result.applied.length === 0 && result.rejected.length === 0 && <span style={{ color: c.textMuted }}>바뀐 것이 없습니다.</span>}
          </div>
        </Card>
      )}

      {error && (
        <Card>
          <span role="alert" style={{ color: c.danger }}>
            {error}
          </span>
        </Card>
      )}
      {diff && !diff.available && (
        <Card>
          <span style={{ color: c.warning }}>
            서버에 GitLab 설정이 없어 비교할 수 없습니다. (build-service 의 GitLab 주소 · 토큰 설정 확인)
            {diff.error && ` — ${diff.error}`}
          </span>
        </Card>
      )}
      {diff && diff.available && diff.error && (
        <Card>
          <span role="alert" style={{ color: c.danger }}>
            {diff.error}
          </span>
        </Card>
      )}

      {diff && diff.available && items.length === 0 && !diff.error && (
        <Card guide="sync-table">
          <span>
            <b style={{ color: c.success }}>GitLab 과 같습니다.</b>
            <span style={{ color: c.textMuted }}> 마지막 비교 {diff.checked_at ?? "-"}</span>
          </span>
        </Card>
      )}
      {(!diff || items.length > 0) && !(diff && !diff.available) && (
        <TableBlock guide="sync-table" style={{ flex: "none", minHeight: "200px", opacity: loading && diff ? 0.6 : 1 }}>
          <div style={{ overflowX: "auto" }}>
            <BaseTable items={items} columns={columns} rowKey={itemKey} />
          </div>
          {!diff && loading && <TableEmptyState>GitLab 과 비교하는 중... (프로젝트가 많아 조금 걸립니다)</TableEmptyState>}
          {!diff && !loading && <TableEmptyState>{error ? "비교하지 못했습니다." : "\"GitLab 과 비교\"를 눌러 주세요."}</TableEmptyState>}
        </TableBlock>
      )}

      <ConfirmModal
        isOpen={confirming}
        title={`등록 반영 — ${chosen.length}개`}
        confirmLabel="반영"
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          // 순환 의존이면 400 으로 전부 거부 — 문구가 이 창에 그대로 보인다
          const res = await applySync(toApplyItems(items, selected));
          setResult(res);
          setSelected(new Set());
          void load(true);
        }}
      >
        <ul style={{ margin: "0 0 12px", paddingLeft: "18px", maxHeight: "40vh", overflowY: "auto" }}>
          {chosen.map((i) => (
            <li key={itemKey(i)}>
              <b style={{ fontWeight: 600 }}>{i.project_name}</b> — {changeText(i)}
            </li>
          ))}
        </ul>
        <p style={{ margin: "0 0 6px" }}>AutoFlow 가 다음 릴리스부터 이 내용으로 연쇄 빌드합니다.</p>
        <p style={{ margin: 0, color: c.textMuted, fontSize: theme.fontSize.sm }}>
          반영 직전에 GitLab 을 다시 읽습니다. 그 사이 값이 바뀐 줄은 반영하지 않고 알려 줍니다. 반영하면 순환 의존이 생기는 경우는 전부 거부합니다.
        </p>
      </ConfirmModal>
    </PageShell>
  );
}
