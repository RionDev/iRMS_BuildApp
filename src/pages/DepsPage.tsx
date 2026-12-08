import type { GuideConfig } from "@common/components/GuideTour";
import { SearchInput } from "@common/components/SearchInput";
import { useThemeStore } from "@common/stores/themeStore";
import axios from "axios";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Card } from "../components/Card";
import { Chips } from "../components/Chips";
import { PageShell } from "../components/PageShell";
import { TypeBadge } from "../components/TypeBadge";
import { PROJECT_TYPE } from "../constants";
import { getProject, listProjects } from "../services/buildService";
import type { ProjectDetail, ProjectItem, ProjectRef } from "../types/build";
import { loadFailText } from "../utils/error";
import { filterProjects } from "../utils/projects";
import { refName } from "../utils/ruleDiff";

const TYPE_OPTIONS = [
  { value: undefined, label: "전체" },
  ...[1, 2, 3].map((t) => ({ value: t as number | undefined, label: PROJECT_TYPE[t].label })),
];

const DEPS_GUIDE: GuideConfig = {
  id: "build/deps",
  steps: [
    { target: "deps-filter", title: "프로젝트 찾기", body: "이름으로 찾거나 유형(STATIC · DYNAMIC · EXECUTABLE)으로 거릅니다." },
    { target: "deps-list", title: "프로젝트 목록", body: "줄마다 유형과, 그 프로젝트가 릴리스되면 다시 빌드되는 프로젝트 수가 있습니다. 줄을 누르면 오른쪽에 자세히 나옵니다." },
    { target: "deps-detail", title: "고른 프로젝트", body: "릴리스되면 AutoFlow 가 다시 빌드하는 프로젝트(도는 순서대로), 자동으로 다시 빌드되지 않는 프로젝트, 이 프로젝트가 직접 쓰는 것을 보여 줍니다. 목록의 이름을 누르면 그 프로젝트로 넘어갑니다." },
  ],
};

/** 프로젝트 이름 목록. 룰에 있는 프로젝트는 누르면 그 프로젝트로 넘어간다. */
function RefList({
  refs,
  ordered = false,
  known,
  onPick,
  empty,
}: {
  refs: ProjectRef[];
  /** 번호를 붙인다 (AutoFlow 가 도는 순서) */
  ordered?: boolean;
  known: ReadonlySet<number>;
  onPick: (id: number) => void;
  empty: string;
}) {
  const { theme } = useThemeStore();
  const c = theme.colors;
  if (refs.length === 0) return <span style={{ color: c.textMuted }}>{empty}</span>;
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag style={{ display: "flex", flexWrap: "wrap", gap: "6px", margin: 0, padding: 0, listStyle: "none" }}>
      {refs.map((r, i) => {
        const clickable = known.has(r.project_id);
        return (
          <li key={r.project_id}>
            <button
              type="button"
              disabled={!clickable}
              onClick={() => onPick(r.project_id)}
              title={clickable ? `${refName(r)} 보기` : "룰에 없는 프로젝트 (STATIC 으로 봅니다)"}
              style={{
                display: "inline-flex",
                gap: "6px",
                alignItems: "center",
                padding: "3px 10px",
                border: `1px solid ${c.border}`,
                borderRadius: theme.radius.sm,
                background: c.surface,
                color: clickable ? c.text : c.textMuted,
                fontFamily: theme.fontFamily,
                fontSize: theme.fontSize.base,
                cursor: clickable ? "pointer" : "default",
              }}
            >
              {ordered && <span style={{ color: c.textMuted, fontSize: theme.fontSize.sm, fontVariantNumeric: "tabular-nums" }}>{i + 1}</span>}
              {refName(r)}
              <TypeBadge type={r.project_type} />
            </button>
          </li>
        );
      })}
    </Tag>
  );
}

/** 의존 관계 — 왼쪽 프로젝트 목록, 오른쪽 고른 프로젝트의 재빌드 순서 · 직접 의존. 그래프 그림은 두지 않는다. */
export function DepsPage() {
  const { theme } = useThemeStore();
  const c = theme.colors;
  const [params, setParams] = useSearchParams();
  const selectedId = Number(params.get("project")) || null;
  const pick = (id: number) => setParams({ project: String(id) });

  const [projects, setProjects] = useState<ProjectItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState<number | undefined>(undefined);

  useEffect(() => {
    listProjects()
      .then((p) => {
        setProjects(p.items);
        setListError(null);
      })
      .catch((e: unknown) => setListError(loadFailText(e)));
  }, []);

  const known = useMemo(() => new Set((projects ?? []).map((p) => p.project_id)), [projects]);
  const shown = useMemo(() => filterProjects(projects ?? [], name, type), [projects, name, type]);

  // 고른 프로젝트 — 새 내용을 받을 때까지 앞 내용을 둔다(깜빡임 없음)
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  useEffect(() => {
    if (selectedId === null) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    let alive = true;
    setDetailLoading(true);
    getProject(selectedId)
      .then((d) => {
        if (!alive) return;
        setDetail(d);
        setDetailError(null);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setDetail(null);
        setDetailError(axios.isAxiosError(e) && e.response?.status === 404 ? "룰에 없는 프로젝트입니다." : loadFailText(e));
      })
      .finally(() => alive && setDetailLoading(false));
    return () => {
      alive = false;
    };
  }, [selectedId]);

  const muted = { color: c.textMuted, fontSize: theme.fontSize.sm };

  return (
    <PageShell title="의존 관계" guide={DEPS_GUIDE}>
      <div style={{ display: "grid", gridTemplateColumns: "minmax(300px, 380px) minmax(0, 1fr)", gap: "16px", alignItems: "start" }}>
        <Card
          title="프로젝트"
          note={projects ? `${shown.length} / ${projects.length}개` : undefined}
          style={{ position: "sticky", top: "12px", maxHeight: "calc(100vh - 150px)" }}
        >
          <div data-guide="deps-filter" style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            <SearchInput aria-label="프로젝트 이름" placeholder="이름 검색" value={name} onChange={(e) => setName(e.target.value)} />
            <Chips ariaLabel="유형" options={TYPE_OPTIONS} value={type} onChange={setType} />
          </div>
          <div data-guide="deps-list" style={{ overflowY: "auto", flex: "1 1 auto", minHeight: "120px", margin: "0 -8px" }}>
            {listError && (
              <span role="alert" style={{ color: c.danger, fontSize: theme.fontSize.sm, padding: "0 8px" }}>
                {listError}
              </span>
            )}
            {projects === null && !listError && <span style={{ ...muted, padding: "0 8px" }}>불러오는 중...</span>}
            {projects !== null && shown.length === 0 && <span style={{ ...muted, padding: "0 8px" }}>맞는 프로젝트가 없습니다.</span>}
            <ul aria-label="프로젝트 목록" style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {shown.map((p) => {
                const on = p.project_id === selectedId;
                return (
                  <li key={p.project_id}>
                    <button
                      type="button"
                      aria-current={on ? "true" : undefined}
                      onClick={() => pick(p.project_id)}
                      style={{
                        display: "flex",
                        width: "100%",
                        gap: "8px",
                        alignItems: "center",
                        padding: "7px 8px",
                        border: "none",
                        borderRadius: theme.radius.sm,
                        background: on ? c.primary : "transparent",
                        color: on ? c.primaryText : c.text,
                        fontFamily: theme.fontFamily,
                        fontSize: theme.fontSize.base,
                        textAlign: "left",
                        cursor: "pointer",
                      }}
                    >
                      <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", fontWeight: on ? 700 : 400 }}>
                        {p.project_name}
                      </span>
                      {/* 고른 줄은 파란 바탕이라 알약 색이 묻히므로 글자로만 */}
                      {on ? <span style={{ fontSize: theme.fontSize.sm }}>{PROJECT_TYPE[p.project_type]?.label}</span> : <TypeBadge type={p.project_type} />}
                      <span
                        title="이 프로젝트가 릴리스되면 AutoFlow 가 다시 빌드하는 프로젝트 수"
                        style={{ fontSize: theme.fontSize.sm, color: on ? c.primaryText : c.textMuted, whiteSpace: "nowrap", minWidth: "72px", textAlign: "right" }}
                      >
                        다시 빌드 {p.rebuild_count}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </Card>

        <div data-guide="deps-detail" style={{ display: "flex", flexDirection: "column", gap: "12px", minWidth: 0, opacity: detailLoading && detail ? 0.6 : 1 }}>
          {selectedId === null && (
            <Card>
              <span style={{ color: c.textMuted }}>
                왼쪽에서 프로젝트를 고르면, 그 프로젝트가 릴리스될 때 다시 빌드되는 프로젝트와 직접 쓰는 프로젝트가 여기 나옵니다.
              </span>
            </Card>
          )}
          {detailError && (
            <Card>
              <span role="alert" style={{ color: c.danger }}>
                {detailError}
              </span>
            </Card>
          )}
          {selectedId !== null && !detail && !detailError && (
            <Card>
              <span style={muted}>불러오는 중...</span>
            </Card>
          )}
          {detail && (
            <>
              <Card>
                <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0, fontSize: theme.fontSize.xxl }}>{refName(detail.project)}</h2>
                  <TypeBadge type={detail.project.project_type} />
                  <span style={muted}>
                    다시 빌드 {detail.rebuild_order.length} · 자동으로 안 됨 {detail.not_rebuilt.length} · 직접 의존 {detail.dependencies.length}
                  </span>
                </div>
              </Card>
              <Card title="이 프로젝트가 릴리스되면" note="AutoFlow 가 번호 순서대로 하나씩 다시 빌드합니다. 중간에 하나가 실패하면 그 위쪽은 건너뜁니다.">
                <RefList refs={detail.rebuild_order} ordered known={known} onPick={pick} empty="다시 빌드되는 프로젝트가 없습니다." />
              </Card>
              <Card title="자동으로 다시 빌드되지 않음" note="이 프로젝트를 쓰지만 DYNAMIC 연결을 거쳐서 AutoFlow 가 건드리지 않습니다.">
                {detail.not_rebuilt.length > 0 && (
                  <p style={{ margin: 0, color: c.warning }}>인터페이스가 바뀌는 릴리스라면 아래 프로젝트는 직접 릴리스해야 합니다.</p>
                )}
                <RefList refs={detail.not_rebuilt} known={known} onPick={pick} empty="해당하는 프로젝트가 없습니다." />
              </Card>
              <Card title="이 프로젝트가 쓰는 것" note="직접 의존하는 프로젝트 (master 의 CMakeLists 기준)">
                <RefList refs={detail.dependencies} known={known} onPick={pick} empty="의존하는 프로젝트가 없습니다." />
              </Card>
            </>
          )}
        </div>
      </div>
    </PageShell>
  );
}
