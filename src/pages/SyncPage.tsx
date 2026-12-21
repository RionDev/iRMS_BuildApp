import type { GuideConfig } from "@common/components/GuideTour";
import { BaseTable, type TableColumn } from "@common/components/BaseTable";
import { Button } from "@common/components/Button";
import { ConfirmModal } from "@common/components/ConfirmModal";
import { ErrorBanner } from "@common/components/ErrorBanner";
import { Icon } from "@common/components/Icon";
import { StatusBadge } from "@common/components/StatusBadge";
import { TableBlock } from "@common/components/TableBlock";
import { TableEmptyState } from "@common/components/TableEmptyState";
import { useFeatures } from "@common/hooks/useFeatures";
import { useThemeStore } from "@common/stores/themeStore";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import { PageShell } from "../components/PageShell";
import { TypeBadge } from "../components/TypeBadge";
import { DIFF_KIND, GROUP_LABEL } from "../constants";
import { BUILD_APP, BuildFeature } from "../features";
import { applySync, getSyncDiff } from "../services/buildService";
import type { ApplyResult, DiffItem, ProjectRef, SyncDiff } from "../types/build";
import { errorMessage, loadFailText } from "../utils/error";
import { changeText, diffDeps, isSelectable, itemKey, refName, toApplyItems } from "../utils/ruleDiff";

const SYNC_GUIDE: GuideConfig = {
  id: "build/sync@2",
  steps: [
    { target: "sidebar", title: "메뉴", body: "빌드 설정의 프로젝트 등록입니다. 연쇄 빌드 화면은 빌드 현황에 있습니다." },
    { target: "sync-compare", title: "GitLab 과 비교", body: "각 프로젝트 master 의 CMakeLists(Thirdparty 는 토픽)를 다시 읽어 지금 등록된 것과 다른 점을 찾습니다. 프로젝트가 많아 조금 걸립니다. 옆에 마지막으로 비교한 시각이 보입니다." },
    { target: "sync-table", title: "다른 점", body: "줄마다 지금 등록된 값과 GitLab 값을 나란히 보여 줍니다. 의존은 더해지는 것(+)과 빠지는 것(−)을 따로 표시합니다. 자물쇠가 붙은 줄(\"확인 필요\" 등)은 반영할 수 없고 이유만 보여 줍니다." },
    { target: "sync-apply", title: "반영", body: "반영할 줄을 체크하고(머리의 칸으로 한꺼번에) 누릅니다. 저절로 반영되는 것은 없습니다. 반영하면 AutoFlow 가 다음 릴리스부터 그 내용으로 연쇄 빌드합니다. 결과는 표 위에 보입니다." },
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

/** 프로젝트 등록 — GitLab master 와 DB 룰을 비교해 고른 줄만 반영한다. 표 카드 하나에 비교 · 반영 · 결과가 다 있다. */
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
  const someOn = chosen.length > 0 && !allOn;

  const toggle = (item: DiffItem) =>
    setSelected((prev) => {
      const next = new Set(prev);
      const k = itemKey(item);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });

  if (loaded && !allowed) return <Navigate to="/runs" replace />;

  const top = { verticalAlign: "top" as const, padding: "10px 12px", lineHeight: 1.7 };
  const wrap = { ...top, whiteSpace: "normal" as const, textAlign: "left" as const };
  const columns: TableColumn<DiffItem>[] = [
    {
      key: "check",
      label: (
        <input
          type="checkbox"
          aria-label="반영할 수 있는 줄 모두 고르기"
          title={allOn ? "모두 풀기" : "반영할 수 있는 줄 모두 고르기"}
          checked={allOn}
          ref={(el) => {
            if (el) el.indeterminate = someOn;
          }}
          disabled={selectable.length === 0}
          onChange={() => setSelected(allOn ? new Set() : new Set(selectable.map(itemKey)))}
        />
      ),
      width: "56px",
      cellStyle: top,
      render: (i) =>
        isSelectable(i) ? (
          <input type="checkbox" aria-label={`${i.project_name} 반영`} checked={selected.has(itemKey(i))} onChange={() => toggle(i)} />
        ) : (
          <span role="img" aria-label={`반영할 수 없음 — ${i.reason ?? "반영할 수 없는 줄"}`} title={i.reason ?? "반영할 수 없는 줄"} style={{ display: "inline-flex", color: c.textMuted }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
              <rect x="4" y="11" width="16" height="10" rx="2" />
              <path d="M8 11V7a4 4 0 0 1 8 0v4" />
            </svg>
          </span>
        ),
    },
    { key: "kind", label: "종류", width: "128px", cellStyle: top, render: (i) => <StatusBadge meta={DIFF_KIND[i.kind]} /> },
    {
      key: "project",
      label: "프로젝트",
      width: "220px",
      cellStyle: top,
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
          {i.reason && <span style={{ color: i.kind === "check" ? c.warningSoftText : c.textMuted }}>{i.reason}</span>}
        </span>
      ),
    },
  ];

  const band = (tone: "muted" | "warning" | "success" | "danger") => ({
    display: "flex",
    alignItems: "center",
    gap: "8px",
    minHeight: "40px",
    padding: "6px 16px",
    boxSizing: "border-box" as const,
    borderBottom: `1px solid ${c.border}`,
    fontSize: theme.fontSize.sm,
    background: { muted: c.surfaceMuted, warning: c.warningSoft, success: c.successSoft, danger: c.dangerSoft }[tone],
    color: { muted: c.textSecondary, warning: c.warningSoftText, success: c.successSoftText, danger: c.dangerSoftText }[tone],
  });
  const box = (tone: "success" | "danger") => ({
    padding: "10px 12px",
    borderRadius: theme.radius.md,
    background: tone === "success" ? c.successSoft : c.dangerSoft,
    color: tone === "success" ? c.successSoftText : c.dangerSoftText,
    fontSize: theme.fontSize.sm,
  });
  const showTable = (!diff || items.length > 0) && !(diff && !diff.available);

  return (
    <PageShell title="프로젝트 등록" description="연쇄 빌드에 넣을 프로젝트와 의존 관계를 GitLab 에서 읽어 등록합니다 — 각 프로젝트 master 의 CMakeLists 기준(Thirdparty 는 GitLab 토픽)" guide={SYNC_GUIDE}>
      <TableBlock guide="sync-table" style={{ flex: "none", maxHeight: "100%", minHeight: "200px" }}>
        {/* 머리 줄: 비교 · 마지막 비교 시각 · 반영 */}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", height: "56px", padding: "0 16px", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
          <Button data-guide="sync-compare" type="button" variant="secondary" icon="update" busy={loading} busyLabel="비교하는 중..." onClick={() => void load(true)} disabled={loading}>
            GitLab 과 비교
          </Button>
          <span style={{ fontSize: theme.fontSize.sm, color: c.textMuted, whiteSpace: "nowrap" }}>
            {diff?.checked_at ? (
              <>
                마지막 비교 <b style={{ color: c.text, fontWeight: 500 }}>{diff.checked_at}</b>
              </>
            ) : loading ? (
              "프로젝트가 많아 조금 걸립니다"
            ) : null}
          </span>
          <span style={{ flex: 1 }} />
          {diff && diff.available && items.length > 0 && (
            <span style={{ fontSize: theme.fontSize.sm, color: c.textMuted, whiteSpace: "nowrap" }}>
              다른 점 <b style={{ color: c.text, fontWeight: 600 }}>{items.length}</b> · 반영할 수 있는 것 <b style={{ color: c.text, fontWeight: 600 }}>{selectable.length}</b>
            </span>
          )}
          {selectable.length > 0 && (
            <Button data-guide="sync-apply" type="button" onClick={() => setConfirming(true)} disabled={chosen.length === 0 || loading}>
              반영{chosen.length > 0 ? ` (${chosen.length})` : ""}
            </Button>
          )}
        </div>

        {error && (
          <ErrorBanner onRetry={() => void load(true)}>{error}</ErrorBanner>
        )}
        {diff && !diff.available && (
          <div role="status" style={band("warning")}>
            <Icon name="alert" />
            서버에 GitLab 설정이 없어 비교할 수 없습니다. (build-service 의 GitLab 주소 · 토큰 설정 확인)
            {diff.error && ` — ${diff.error}`}
          </div>
        )}
        {diff && diff.available && diff.error && <ErrorBanner onRetry={() => void load(true)}>{diff.error}</ErrorBanner>}
        {diff && diff.available && items.length > 0 && <div style={band("muted")}>저절로 반영되는 것은 없습니다. 반영할 줄을 골라 "반영" 을 누르세요.</div>}

        {result && (
          <div role="status" style={{ display: "flex", flexDirection: "column", gap: "8px", padding: "12px 16px", borderBottom: `1px solid ${c.border}`, flexShrink: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <b style={{ fontSize: theme.fontSize.base }}>반영 결과</b>
              <Button type="button" variant="ghost" size="sm" icon="x" aria-label="반영 결과 닫기" title="닫기" onClick={() => setResult(null)} style={{ marginLeft: "auto" }} />
            </div>
            {result.applied.length > 0 && (
              <div style={box("success")}>
                <b>반영함 {result.applied.length}개</b> — {result.applied.map((a) => `${a.project_name}(${DIFF_KIND[a.kind].label})`).join(", ")}
              </div>
            )}
            {result.rejected.length > 0 && (
              <div style={box("danger")}>
                <b>반영하지 못함 {result.rejected.length}개</b>
                <ul style={{ margin: "4px 0 0", paddingLeft: "18px" }}>
                  {result.rejected.map((r) => (
                    <li key={`${r.project_id}:${r.kind}`}>
                      {r.project_name}({DIFF_KIND[r.kind].label}) — {r.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {result.applied.length === 0 && result.rejected.length === 0 && <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm }}>바뀐 것이 없습니다.</span>}
          </div>
        )}

        {diff && diff.available && items.length === 0 && !diff.error && (
          <div style={{ ...band("success"), borderBottom: "none" }}>
            <Icon name="check" />
            <b>GitLab 과 같습니다.</b> 반영할 것이 없습니다.
          </div>
        )}
        {showTable && (
          <div style={{ overflow: "auto", minHeight: 0, opacity: loading && diff ? 0.6 : 1 }}>
            <BaseTable items={items} columns={columns} rowKey={itemKey} />
            {!diff && loading && <TableEmptyState>GitLab 과 비교하는 중... (프로젝트가 많아 조금 걸립니다)</TableEmptyState>}
            {!diff && !loading && <TableEmptyState>{error ? "비교하지 못했습니다." : "\"GitLab 과 비교\"를 눌러 주세요."}</TableEmptyState>}
          </div>
        )}
      </TableBlock>

      <ConfirmModal
        isOpen={confirming}
        title={`등록 반영 — ${chosen.length}개`}
        confirmLabel="반영"
        busyLabel="반영하는 중..."
        formatError={errorMessage}
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          // 순환 의존이면 400 으로 전부 거부 — 문구가 이 창에 그대로 보인다
          const res = await applySync(toApplyItems(items, selected));
          setResult(res);
          setSelected(new Set());
          void load(true);
        }}
      >
        <ul style={{ margin: "0 0 12px", paddingLeft: "18px", maxHeight: "40vh", overflowY: "auto", color: c.text }}>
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
