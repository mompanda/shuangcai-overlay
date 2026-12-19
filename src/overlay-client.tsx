"use client";

import { type CSSProperties, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { buildChart, chainEdges } from "../lib/chart.mjs";
import { pickingTargets, resolvePendingGame, withPickingRows } from "../lib/picking.mjs";

import { visibleRows, visibleWindow } from "../lib/view.mjs";
import { live, loadDraws, offline } from "../lib/client-data.mjs";
import { readSelections, saveSelection as writeRecord, removeSelection as deleteRecord, importSelections, storageKey } from "../lib/selections.mjs";

type Game = "ssq" | "dlt";
type Zone = "front" | "back";
type Kind = "horizontal" | "vertical" | "diagonal";
type Draw = { game: Game; issue: string; front: number[]; back: number[] };
type Source = { latestIssue: string; sourceUpdated: string | null };
type Data = {
  draws: Draw[];
  source: string;
  status: {
    mode: "snapshot" | "live"; snapshotAt?: string; message?: string;
    lastCheckedAt?: string | null; lastSuccessAt?: string | null; error?: string | null;
    mirror?: boolean; offlineFallback?: boolean;
    sources?: Partial<Record<Game, Source>>;
  };
};
type Cell = {
  number: number; count: number; sources: Game[]; omission: number | null; lowerBound: boolean;
  horizontal: boolean; vertical: boolean; diagonal: boolean;
};
type Row = { issue: string; ssq: Draw | null; dlt: Draw | null; complete: boolean; adjacentPrevious: boolean; front: Cell[]; back: Cell[] };
type PickingRow = Row & { future: boolean; pickableGames: Game[] };
type PickingTarget = { baseIssue: string; issue: string; estimated: boolean };
type Edge = { fromIssue: string; toIssue: string; zone: Zone; from: number; to: number; kind: Kind };
type Selection = { issue: string | null; id: string; title: string; game: Game; front: number[]; back: number[]; createdAt: string };
const CHART_ROW_HEIGHT = 32;
const pad = (value: number) => String(value).padStart(2, "0");
const names: Record<Game, string> = { ssq: "双色球", dlt: "大乐透" };
const numberLimit = (game: Game, zone: Zone) => zone === "front" ? (game === "ssq" ? 33 : 35) : (game === "ssq" ? 16 : 12);
const kinds: [Kind, string][] = [["horizontal", "横连号"], ["vertical", "竖连号"], ["diagonal", "斜连号"]];
const formatTime = (value?: string | null) => {
  if (!value) return "尚未记录";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false,
  }).format(date);
};

function failure(cause: unknown) {
  return cause instanceof Error ? cause.message : "操作失败，请重试。";
}

export default function OverlayClient() {
  const [data, setData] = useState<Data | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [recent, setRecent] = useState(50);
  const [year, setYear] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [appliedRange, setAppliedRange] = useState({ start: "", end: "" });
  const [rangeError, setRangeError] = useState("");
  const [omissions, setOmissions] = useState(true);
  const [overlapOnly, setOverlapOnly] = useState(false);
  const [showLines, setShowLines] = useState(true);
  const [highlights, setHighlights] = useState<Record<Kind, boolean>>({ horizontal: true, vertical: true, diagonal: true });
  const [selectedIssue, setSelectedIssue] = useState("");
  const [game, setGame] = useState<Game>("dlt");
  const [front, setFront] = useState<number[]>([]);
  const [back, setBack] = useState<number[]>([]);
  const [title, setTitle] = useState("");
  const [draftIssue, setDraftIssue] = useState<string | null>(null);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [selectionReadState, setSelectionReadState] = useState<"loading" | "ready" | "failed">("loading");
  const [historyNotice, setHistoryNotice] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [fileMode, setFileMode] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const importRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const [selectionError, setSelectionError] = useState("");
  const [pickNotice, setPickNotice] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectionRef = useRef<HTMLElement>(null);
  const historyRef = useRef<HTMLElement>(null);

  const loadData = useCallback(async (refresh = false) => {
    if (busy.current) return;
    busy.current = true;
    if (refresh) { setSyncing(true); setMessage(""); }
    try {
      const result = await loadDraws(refresh) as Data;
      setData(old => {
        if (!old) return result;
        // Metadata can change while the archive and chart stay identical.
        if (old.draws.length > result.draws.length && !live) return { ...old, status: { ...old.status, mirror: false, offlineFallback: true } };
        const same = old.draws.length === result.draws.length &&
          old.status.sources?.dlt?.latestIssue === result.status.sources?.dlt?.latestIssue &&
          old.status.sources?.ssq?.latestIssue === result.status.sources?.ssq?.latestIssue;
        return same ? { ...result, draws: old.draws } : result;
      });
      setError("");
      if (refresh && !result.status.error) setMessage(live ? "已检查开奖来源。" : result.status.mirror ? "已核对公开开奖数据。" : "已重新读取本站快照，暂时无法核对在线来源。");
    } catch (cause) { setError(failure(cause)); }
    finally { setLoading(false); setSyncing(false); busy.current = false; }
  }, []);
  const loadSelections = useCallback(() => {
    try {
      setSelections(readSelections() as Selection[]);
      setSelectionReadState("ready"); setHistoryError("");
    } catch (cause) { setSelectionReadState("failed"); setHistoryError(failure(cause)); }
  }, []);
  useEffect(() => {
    setFileMode(offline());
    void loadData().then(() => {
      if (!offline() && location.origin === "https://mompanda.github.io") void loadData();
    });
    loadSelections();
    const changed = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) loadSelections();
    };
    window.addEventListener("storage", changed);
    const timer = offline() ? undefined : window.setInterval(() => {
      if (!document.hidden) void loadData();
    }, live ? 60_000 : 900_000);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", changed);
    };
  }, [loadData, loadSelections]);

  const rows = useMemo(() => buildChart(data?.draws || []) as Row[], [data?.draws]);
  const allEdges = useMemo(() => chainEdges(rows) as Edge[], [rows]);
  const targets = useMemo(() => pickingTargets(data?.draws || []) as Record<Game, PickingTarget | null>, [data?.draws]);
  const pickingRows = useMemo(() => withPickingRows(rows, targets) as PickingRow[], [rows, targets]);
  const years = useMemo(() => [...new Set(pickingRows.map(row => row.issue.slice(0, 4)))].reverse(), [pickingRows]);
  const inRange = Boolean(appliedRange.start || appliedRange.end);
  const visible = useMemo(() => visibleRows(pickingRows, year, appliedRange, recent) as PickingRow[],
    [pickingRows, year, appliedRange, recent]);
  const { first, last } = visibleWindow(visible.length, scrollY, CHART_ROW_HEIGHT);
  const rendered = visible.slice(first, last);
  const visibleIndex = useMemo(() => new Map(visible.map((row, index) => [row.issue, index])), [visible]);
  const edges = useMemo(() => showLines ? allEdges.filter(edge => {
    const from = visibleIndex.get(edge.fromIssue), to = visibleIndex.get(edge.toIssue);
    return highlights[edge.kind] && from !== undefined && to !== undefined && from >= first && to < last;
  }) : [], [allEdges, highlights, visibleIndex, showLines, first, last]);
  const inspected = visible.find(row => row.issue === selectedIssue) || visible.findLast(row => !row.future) || visible.at(-1);
  const paired = rows.filter(row => row.complete).length;
  const latest = rows.at(-1);
  const target = targets[game];
  const targetVisible = Boolean(target && visibleIndex.has(target.issue));
  const countSsq = data?.draws.filter(draw => draw.game === "ssq").length || 0;
  const countDlt = data?.draws.filter(draw => draw.game === "dlt").length || 0;
  const visibleLastIssue = visible.at(-1)?.issue;
  const visibleFirstIssue = visible[0]?.issue;
  useLayoutEffect(() => {
    const element = scrollRef.current;
    if (element) {
      element.scrollTop = element.scrollHeight;
      setScrollY(element.scrollTop);
    }
  }, [visibleLastIssue, visibleFirstIssue, recent, year, appliedRange]);
  function jumpToZone(zone: Zone) {
    scrollRef.current?.scrollTo({ left: zone === "front" ? 0 : 35 * 30 });
  }
  function sync() { void loadData(true); }
  function resetRange() {
    setStart(""); setEnd(""); setAppliedRange({start:"",end:""}); setRangeError("");
  }
  function applyRange() {
    if ((start && !/^20\d{2}(?!000)\d{3}$/.test(start)) || (end && !/^20\d{2}(?!000)\d{3}$/.test(end))) {
      setRangeError("请填写7位完整期号，例如2026119，末三位不能全为零。"); return;
    }
    if (start && end && start > end) { setRangeError("起始期号应小于或等于结束期号。"); return; }
    setRangeError(""); setAppliedRange({ start, end });
  }
  function changeGame(next: Game) {
    if (next === game) return;
    if ((front.length || back.length) && !window.confirm("切换彩种会清空当前草稿，继续吗？")) return;
    setPickNotice(`已切换为${names[next]}。${front.length || back.length ? "原未保存草稿已清空。" : ""}`);
    setGame(next); setHistoryNotice(""); setFront([]); setBack([]); setDraftIssue(null); setTitle(""); setMessage(""); setSelectionError("");
  }
  function toggleNumber(zone: Zone, number: number) {
    if (!Number.isInteger(number) || number < 1 || number > numberLimit(game, zone)) return;
    if (target && (!draftIssue || draftIssue === target.issue)) { togglePendingNumber(game, target.issue, zone, number); return; }
    const setter = zone === "front" ? setFront : setBack;
    setter(old => old.includes(number) ? old.filter(value => value !== number) : [...old, number].sort((a, b) => a - b));
  }
  function togglePendingNumber(nextGame: Game, issue: string, zone: Zone, number: number) {
    if (targets[nextGame]?.issue !== issue || !Number.isInteger(number) || number < 1 || number > numberLimit(nextGame, zone)) return;
    if ((game !== nextGame || (draftIssue && draftIssue !== issue)) && (front.length || back.length) &&
        !window.confirm("开始另一份选号会清空当前草稿，继续吗？")) return;
    setSelectedIssue(issue); setSelectionError(""); setHistoryNotice(""); setMessage("");
    if (game !== nextGame || draftIssue !== issue) {
      setPickNotice(game !== nextGame || front.length || back.length
        ? `已开始${names[nextGame]}${issue}期选号。${front.length || back.length ? "原未保存草稿已清空。" : ""}` : "");
      setGame(nextGame); setFront(zone === "front" ? [number] : []); setBack(zone === "back" ? [number] : []);
      setTitle("");
    } else {
      const setter = zone === "front" ? setFront : setBack;
      setter(old => old.includes(number) ? old.filter(value => value !== number) : [...old, number].sort((a, b) => a - b));
    }
    setDraftIssue(issue);
  }
  function returnToCurrent() {
    setYear(""); setStart(""); setEnd(""); setAppliedRange({ start: "", end: "" }); setRangeError("");
    if (!target) return;
    // Include a lagging game's actual next issue even when the other game is far ahead.
    setRecent(Math.max(50, pickingRows.length - pickingRows.findIndex(row => row.issue === target.issue)));
    setSelectedIssue(target.issue);
    window.requestAnimationFrame(() => {
      const scroller = scrollRef.current;
      if (scroller) {
        const distance = pickingRows.length - 1 - pickingRows.findIndex(row => row.issue === target.issue);
        scroller.scrollTop = scroller.scrollHeight - scroller.clientHeight - distance * CHART_ROW_HEIGHT;
        scroller.scrollIntoView({block: "nearest"});
      }
    });
  }
  const canSave = front.length >= (game === "dlt" ? 5 : 6) && back.length >= (game === "dlt" ? 2 : 1);
  function saveSelection() {
    setSelectionError(""); setMessage("");
    try {
      const records = writeRecord({ title, issue: draftIssue, game, front, back }) as Selection[];
      setSelections(records); setSelectionReadState("ready");
      setHistoryError(""); setHistoryNotice("方案已保存在当前浏览器。");
      setMessage("方案已保存，可在我的记录中查看。");
    } catch (cause) { setSelectionError(failure(cause)); }
  }
  function removeSelection(id: string) {
    if (!window.confirm("确定删除这份本地方案吗？")) return;
    try {
      setSelections(deleteRecord(id) as Selection[]);
      setHistoryNotice("已删除这份本地方案。"); setHistoryError("");
    } catch (cause) { setHistoryError(failure(cause)); }
  }
  function exportBackup() {
    try {
      const records = readSelections();
      const url = URL.createObjectURL(new Blob([JSON.stringify(records, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url; link.download = "shuangcai-" + new Date().toISOString().slice(0, 10) + ".json";
      link.click(); window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      setHistoryError(""); setHistoryNotice("已生成备份，请妥善保存文件。");
    } catch (cause) { setHistoryError(failure(cause)); }
  }
  async function importBackup(file?: File) {
    if (!file) return;
    try {
      if (file.size > 10 * 1024 * 1024) throw new Error("备份文件不能超过 10 MB。");
      const records = importSelections(await file.text()) as Selection[];
      setSelections(records); setSelectionReadState("ready"); setHistoryError("");
      setHistoryNotice("已合并备份，共有 " + records.length + " 份方案，重复编号保留本地版本。");
    } catch (cause) { setHistoryError(failure(cause)); }
  }
  function cellTitle(cell: Cell, zone: Zone, future = false) {
    const label = `${zone === "front" ? "红球／前区" : "蓝球／后区"} ${pad(cell.number)}`;
    if (future) return `${label}：待开奖选号，尚无开奖结果，不计算遗漏。`;
    if (cell.count) return `${label}：${cell.sources.map(source => names[source]).join("、")}${cell.count === 2 ? "，同期重叠" : ""}${kinds.filter(([kind]) => cell[kind]).map(([, name]) => `；${name}`).join("")}`;
    if (cell.omission === null) return `${label}：这一期数据未配齐，遗漏未知。`;
    return `${label}：连续${cell.lowerBound ? "至少" : ""}${cell.omission}个完整期未出现${cell.lowerBound ? "；之前存在数据边界或缺失，不能确定完整遗漏长度" : ""}。`;
  }

  const stale = !live && data?.status.snapshotAt && Date.now() - Date.parse(data.status.snapshotAt) > 3 * 86400000;
  return (
    <main className="workspace">
      <header className="site-header">
        <div className="identity"><span className="identity-icon" aria-hidden="true"><i /><i /><i /><i /></span><div><h1>双彩重叠走势图</h1><p>把两个彩种，放在同一张图里看。</p></div></div>
        <nav aria-label="页面导航"><a className="nav-active" href="#chart">同期走势</a><button onClick={() => selectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>自主选号</button><button onClick={() => historyRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>我的记录<span className="nav-count">{selectionReadState === "ready" ? selections.length : "—"}</span></button></nav>
        {fileMode ? <span className="sync-button offline-label">离线版</span> : <button className="button button-primary sync-button" onClick={sync} disabled={syncing}><span className={syncing ? "sync-symbol spinning" : "sync-symbol"} aria-hidden="true">↻</span>{syncing ? "正在检查" : live ? "同步开奖" : "刷新数据"}</button>}
      </header>
      <section className="source-strip" aria-label="数据状态">
        <div className="source-item"><span className="source-dot red" /><strong>双色球</strong><span>{data?.status.sources?.ssq?.latestIssue || "—"}期</span>{data?.status.sources?.ssq?.sourceUpdated && <small>来源更新 {data.status.sources.ssq.sourceUpdated}</small>}</div>
        <div className="source-item"><span className="source-dot blue" /><strong>大乐透</strong><span>{data?.status.sources?.dlt?.latestIssue || "—"}期</span>{data?.status.sources?.dlt?.sourceUpdated && <small>来源更新 {data.status.sources.dlt.sourceUpdated}</small>}</div>
        <span className="source-check">{loading ? "正在读取开奖数据…" : data?.status.mode === "snapshot" ? `快照生成于 ${formatTime(data.status.snapshotAt)}` : data?.status.lastCheckedAt ? `检查于 ${formatTime(data.status.lastCheckedAt)}` : "尚未完成在线检查"} <span>北京时间</span></span>
      </section>
      {!live && data && <p className="snapshot-note" role="status">
        {fileMode ? "此文件使用内置快照，不会自动更新。" : data.status.mirror ? "已核对公开开奖数据。仅供历史观察。" : data.status.offlineFallback ? "在线来源暂不可用，当前显示本站快照。" : "刷新时核对公开开奖数据，来源不可用时保留本站快照。"}
        {stale && <strong> 快照已超过 3 天，请核对最新开奖公告。</strong>}
      </p>}
      {(error || data?.status.error) && <div className="notice notice-error" role="alert"><strong>数据读取或更新失败</strong><span>{error || data?.status.error} {data?.draws.length ? "当前继续显示已验证数据。" : "暂不显示未经验证的开奖数据。"}</span><button onClick={sync} disabled={syncing}>重试</button></div>}
      {message && <div className="notice notice-success" role="status"><span>{message}</span><button aria-label="关闭提示" onClick={() => setMessage("")}>×</button></div>}
      <section id="chart" className={optionsOpen ? "chart-section expanded" : "chart-section"} aria-labelledby="chart-title">
        <div className="section-heading"><div><h2 id="chart-title">同期走势</h2><span className="heading-note">按年份与期序号合并，不按开奖日期配对</span></div><span className="archive-count">双色球 {countSsq} 期 <i /> 大乐透 {countDlt} 期 <i /> 已配对 {paired} 期</span></div>
        <div className="filter-bar">
          <div className="segmented" aria-label="显示期数">{[50, 120, 300, 500].map(number => <button key={number} aria-pressed={!inRange && recent === number} className={!inRange && recent === number ? "selected" : ""} onClick={() => { resetRange(); setRecent(number); }}>近{number}期</button>)}</div>
          <button className="text-button options-button" aria-expanded={optionsOpen} aria-controls="range-fields chart-options" onClick={() => setOptionsOpen(v => !v)}>{optionsOpen ? "收起设置" : inRange || year ? "筛选中 · 设置" : "区间与图表设置"}</button>
          <div id="range-fields" className="range-fields" onKeyDown={e => { if (e.key === "Enter" && e.target instanceof HTMLInputElement) applyRange(); }}><select aria-label="年份" value={year} onChange={event => setYear(event.target.value)}><option value="">全部年份</option>{years.map(value => <option key={value}>{value}</option>)}</select><input aria-label="起始期号" inputMode="numeric" placeholder="起始期号" maxLength={7} value={start} onChange={event => setStart(event.target.value)} /><span>至</span><input aria-label="结束期号" inputMode="numeric" placeholder="结束期号" maxLength={7} value={end} onChange={event => setEnd(event.target.value)} /><button className="button button-quiet" onClick={applyRange}>查询</button>{(year || appliedRange.start || appliedRange.end) && <button className="text-button" onClick={() => { setYear(""); setStart(""); setEnd(""); setAppliedRange({ start: "", end: "" }); setRangeError(""); }}>重置</button>}</div>
        </div>
        {rangeError && <p className="inline-error" role="alert">{rangeError}</p>}
        <div className="picking-toolbar" aria-label="当期选号">
          <div className="segmented chart-game-switch" aria-label="走势图选号彩种">{(["dlt", "ssq"] as Game[]).map(value => <button key={value} aria-pressed={game === value} className={game === value ? "selected" : ""} onClick={() => changeGame(value)}>{names[value]}</button>)}</div>
          <div className="picking-target"><strong>{target ? `${names[game]} · ${target.issue}期可选号` : `${names[game]}尚无可推算期号`}</strong><span>{game === "dlt" ? "当前范围：前区01—35、后区01—12。" : "当前范围：红球01—33、蓝球01—16。"}{target ? `依据已收录${target.baseIssue}期，预计下一期，期号随来源校准。` : "先同步该彩种的开奖记录。"}{target && !targetVisible ? " 当前筛选未显示选号行。" : ""}</span></div>
          {target && <button className="text-button return-current" onClick={returnToCurrent}>回到当期选号</button>}
        </div>
        <div id="chart-options" className="chart-tools">
          <div className="toggle-list"><label><input type="checkbox" checked={omissions} onChange={event => setOmissions(event.target.checked)} />遗漏数据</label>{kinds.map(([kind, label]) => <label className={`toggle-${kind}`} key={kind}><input type="checkbox" checked={highlights[kind]} onChange={event => setHighlights(old => ({ ...old, [kind]: event.target.checked }))} /><span className={`line-sample ${kind}`} />{label}</label>)}<label><input type="checkbox" checked={showLines} onChange={event => setShowLines(event.target.checked)} />连接线</label><label><input type="checkbox" checked={overlapOnly} onChange={event => setOverlapOnly(event.target.checked)} />只突出重叠</label></div>
          <div className="source-legend"><span><i className="legend-circle" />双色球</span><span><i className="legend-square" />大乐透</span><span><i className="legend-double">×2</i>同期同号</span></div>
        </div>
        {visible.length > 0 && <div className="zone-jump">
          <span>左右滑动查看全部号码</span>
          <button className="text-button" onClick={() => jumpToZone("front")}>红球 / 前区</button>
          <button className="text-button" onClick={() => jumpToZone("back")}>蓝球 / 后区</button>
        </div>}
        {loading && !data ? <div className="chart-empty" role="status"><span className="loading-dots">•••</span><h3>正在读取已验证的开奖数据</h3><p>开奖号码与遗漏信息加载后会显示在这里。</p></div> : !visible.length ? <div className="chart-empty"><h3>{rows.length ? "这个范围内没有开奖记录" : "还没有可展示的数据"}</h3><p>{rows.length ? "调整年份或期号范围后再试。" : "请检查数据来源并重试。"}</p></div> :
          <div className="chart-scroll" style={{ "--chart-row-height": `${CHART_ROW_HEIGHT}px` } as CSSProperties} ref={scrollRef} onScroll={event => {
            const top = event.currentTarget.scrollTop;
            if (Math.abs(top - scrollY) >= 5 * CHART_ROW_HEIGHT) setScrollY(top);
          }} tabIndex={0} aria-label="双彩走势表，可横向和纵向滚动">
            <div className="chart-table" role="table" aria-label="双色球与大乐透同期合并走势图" aria-rowcount={visible.length + 2} aria-colcount={52}>
              <div className="chart-head" role="rowgroup">
                <div className="chart-group-row" role="row"><div className="issue-head" role="columnheader">期号</div><div className="zone-head zone-front" role="columnheader" aria-colspan={35}>红球 / 前区 <small>01—35</small></div><div className="zone-head zone-back" role="columnheader" aria-colspan={16}>蓝球 / 后区 <small>01—16</small></div></div>
                <div className="number-row grid-row" role="row"><div className="issue-head" role="columnheader">同年同序号</div>{Array.from({ length: 51 }, (_, index) => <div className={`column-number ${index >= 35 ? "back-zone" : "front-zone"} ${index === 35 ? "zone-divider" : ""} ${(index >= 33 && index < 35) || index >= 47 ? "exclusive-number" : ""}`} role="columnheader" key={index} title={index >= 33 && index < 35 ? "仅大乐透前区使用" : index >= 47 ? "仅双色球蓝球使用" : undefined}>{pad(index < 35 ? index + 1 : index - 34)}</div>)}</div>
              </div>
              <div className="chart-body" role="rowgroup" style={{ height: visible.length * CHART_ROW_HEIGHT, paddingTop: first * CHART_ROW_HEIGHT }}>
                {showLines && <svg className={`chain-overlay ${overlapOnly ? "dimmed-lines" : ""}`} width="1634" height={visible.length * CHART_ROW_HEIGHT} aria-hidden="true">{edges.map((edge, index) => { const offset = edge.zone === "front" ? 0 : 35; return <line key={`${edge.fromIssue}-${edge.toIssue}-${edge.zone}-${edge.from}-${edge.to}-${index}`} className={`chain-line ${edge.kind}`} x1={104 + (offset + edge.from - .5) * 30} y1={(visibleIndex.get(edge.fromIssue)! + .5) * CHART_ROW_HEIGHT} x2={104 + (offset + edge.to - .5) * 30} y2={(visibleIndex.get(edge.toIssue)! + .5) * CHART_ROW_HEIGHT} />; })}</svg>}
                {rendered.map((row, offset) => {
                  const pickingGame = row.pickableGames.includes(game) ? game : row.pickableGames[0];
                  return <div key={row.issue} aria-rowindex={first + offset + 3} data-issue={row.issue} data-pick-game={pickingGame} className={`data-row grid-row ${inspected?.issue === row.issue ? "inspected-row" : ""} ${!row.complete ? "partial-row" : ""} ${pickingGame ? "pickable-row" : ""} ${row.future ? "future-row" : ""}`} role="row">
                  <div className="issue-cell" role="rowheader"><button aria-pressed={inspected?.issue === row.issue} onClick={() => setSelectedIssue(row.issue)}><strong>{row.issue}</strong>{row.future ? <small>待开奖选号</small> : !row.complete && <small>{row.ssq ? "缺大乐透" : "缺双色球"}{pickingGame ? " 可选" : ""}</small>}</button></div>
                  {(["front", "back"] as Zone[]).flatMap(zone => row[zone].map((cell, index) => {
                    const activeKinds = kinds.filter(([kind]) => highlights[kind] && cell[kind]).map(([kind]) => `is-${kind}`).join(" ");
                    const pending = Boolean(pickingGame);
                    const cellGame = resolvePendingGame(row.pickableGames, game, zone, cell.number) as Game | null;
                    const picked = Boolean(cellGame) && game === cellGame && draftIssue === row.issue && (zone === "front" ? front : back).includes(cell.number);
                    const pickLabel = `${row.issue}期 ${cellGame ? names[cellGame] : ""} ${zone === "front" ? "前区" : "后区"}${pad(cell.number)}`;
                    const switchHint = cellGame && cellGame !== game ? `将切换为${names[cellGame]}并清空未保存草稿。` : "";
                    return <div className={`number-cell ${zone}-zone ${zone === "back" && index === 0 ? "zone-divider" : ""} ${activeKinds} ${picked ? "draft-picked" : ""} ${overlapOnly && cell.count !== 2 && !pending ? "cell-dimmed" : ""}`} role="cell" key={`${zone}-${cell.number}`} title={cellTitle(cell, zone, row.future)} aria-label={cellTitle(cell, zone, row.future)}>
                      {cell.count > 0 ? <span className={`number-mark ${cell.count === 2 ? "mark-double" : cell.sources.includes("ssq") ? "mark-ssq" : "mark-dlt"}`}><span>{pad(cell.number)}</span>{cell.count === 2 && <sup>×2</sup>}</span> : omissions && !row.future ? <span className={`omission ${cell.omission === null ? "unknown" : ""}`}>{cell.omission === null ? "?" : `${cell.lowerBound ? "≥" : ""}${cell.omission}`}</span> : null}
                      {cellGame && <button type="button" className={`pending-pick ${picked ? "is-picked" : ""}`} aria-label={`${pickLabel}${switchHint ? `；${switchHint}` : ""}`} aria-pressed={picked} title={`${pickLabel}：${picked ? "点击取消手选" : "点击加入手选"}。${switchHint}${cellTitle(cell, zone, row.future)}`} onClick={() => togglePendingNumber(cellGame, row.issue, zone, cell.number)}>
                        {!cell.count && <span className="pending-number">{pad(cell.number)}</span>}
                        {picked && <span className="draft-check" aria-hidden="true">✓</span>}
                      </button>}
                    </div>;
                  }))}
                </div>; })}
              </div>
            </div>
          </div>}
        <div className="chart-caption"><span>{visible.length ? `显示 ${visible[0].issue}—${visible.at(-1)?.issue}，${visible.filter(row => !row.future).length}行开奖记录${visible.some(row => row.future) ? `＋${visible.filter(row => row.future).length}行选号预览` : ""}` : "无可显示期号"} <span className="caption-divider">|</span>“≥”为已知遗漏下限，“?”为数据未配齐</span><span>34—35仅大乐透前区；13—16仅双色球蓝球 <span className="scroll-hint">左右滑动看完整号码</span></span></div>
        {target && <div className="pending-help"><span><i aria-hidden="true" />{targetVisible ? `点击${target.issue}期号码格选择${names[game]}，再点取消。` : "选号行在当前筛选范围外，可点击“回到当期选号”。"}点另一待开彩种的专属号码可切换彩种，有草稿时会先请你确认。青色框与下方同步，手选不会写入开奖记录。{pickNotice && <strong role="status"> {pickNotice}</strong>}</span><button className="text-button" onClick={() => selectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })}>查看并保存手选</button></div>}
        {inspected && <div className="row-detail">
          <div className="detail-issue"><strong>{inspected.issue}期</strong><span>{inspected.future ? "预计下一期 · 待开奖选号" : inspected.complete ? "完整配对" : "数据尚未配齐"}</span></div>
          {(["ssq", "dlt"] as Game[]).map(key => <div className="detail-draw" key={key}><span className={`detail-game ${key}`}>{names[key]}</span>{inspected[key] ? <><span className="detail-front">{inspected[key]!.front.map(pad).join("  ")}</span><span className="detail-plus">+</span><span className="detail-back">{inspected[key]!.back.map(pad).join("  ")}</span></> : <span className="muted">{inspected.future ? "尚无开奖结果" : "待来源补齐"}</span>}</div>)}
          <div className="detail-overlap">重叠 <strong>{inspected.front.filter(cell => cell.count === 2).map(cell => `红${pad(cell.number)}`).concat(inspected.back.filter(cell => cell.count === 2).map(cell => `蓝${pad(cell.number)}`)).join("、") || (inspected.complete ? "无" : "待确认")}</strong></div>
        </div>}
        <details className="chart-help"><summary>怎样读取这张图？</summary><div><p>每行合并同年同序号的双色球和大乐透，日期可能不同。红区与蓝区各自计算；只有同一区域、同一号码来自两个彩种时才标记×2。</p><p>每个彩种按自己最新收录期预留下一期选号位置；两彩目标不同时，会分别保留对应行。空白选号行不计入开奖记录、遗漏或连线。预计期号按同年期序号加一，不推断年度末期；跨年以来源实际新年期号校准。</p><p>横连号是同一期同一区域内相邻号码；竖连号是相邻完整期的同号；斜连号是相邻完整期号码差1。跨年、期号断档或未配齐时不连接竖线和斜线。高亮先用全部已验证记录计算，再应用显示筛选。</p><p>遗漏表示号码在连续完整配对期内未出现的期数。来源缺失时显示“?”，历史边界或缺失后的已知连续段显示“≥”。来源更新日期指新浪页面更新时间，具体开奖日期以官方公告为准。</p></div></details>
      </section>
      <section className="selection-section" ref={selectionRef} aria-labelledby="selection-title">
        <div className="section-heading"><div><h2 id="selection-title">自主选号</h2><span className="heading-note">选好号码后，方案会保存在当前浏览器</span></div><div className="segmented game-switch">{(["dlt", "ssq"] as Game[]).map(value => <button key={value} aria-pressed={game === value} className={game === value ? "selected" : ""} onClick={() => changeGame(value)}>{names[value]}</button>)}</div></div>
        <div className="number-pickers">
          {(["front", "back"] as Zone[]).map(zone => {
            const selected = zone === "front" ? front : back;
            const limit = numberLimit(game, zone);
            return <div key={zone} className={`number-picker ${zone}-picker`}><div className="picker-heading"><strong>{zone === "front" ? (game === "ssq" ? "红球" : "前区") : (game === "ssq" ? "蓝球" : "后区")}</strong><span>已选 <b>{selected.length}</b> 个</span></div><div className="picker-grid">{Array.from({ length: zone === "front" ? 35 : 16 }, (_, index) => index + 1).map(number => <button key={number} aria-label={`${zone === "front" ? "前区" : "后区"}${pad(number)}`} aria-pressed={selected.includes(number)} disabled={number > limit} className={selected.includes(number) ? "picked" : ""} onClick={() => toggleNumber(zone, number)}>{pad(number)}</button>)}</div></div>;
          })}
        </div>
        <div className="selection-summary"><div className="chosen-numbers"><span>{draftIssue ? `${draftIssue}期手选` : "当前选择"}</span><strong className="detail-front">{front.length ? front.map(pad).join("  ") : "未选择"}</strong><span>+</span><strong className="detail-back">{back.length ? back.map(pad).join("  ") : "未选择"}</strong></div><span className="selection-requirement">{draftIssue && target && draftIssue !== target.issue ? `当前编辑${draftIssue}期记录，清空选择后可开始新一期。` : target ? `点号用于预计${target.issue}期。` : ""}{game === "dlt" ? "至少选择5个前区与2个后区" : "至少选择6个红球与1个蓝球"}，可保存为观察池</span></div>
        <div className="selection-actions"><input aria-label="方案名称" placeholder="给方案起个名字（可选）" maxLength={60} value={title} onChange={event => setTitle(event.target.value)} /><div><button className="text-button" onClick={() => { setFront([]); setBack([]); setTitle(""); setDraftIssue(null); setPickNotice(""); setHistoryNotice(""); setMessage(""); }}>清空选择</button><button className="button button-primary" onClick={saveSelection} disabled={!canSave || selectionReadState !== "ready"}>保存方案</button></div></div>
        {historyNotice === "方案已保存在当前浏览器。" && !selectionError && <p className="history-note" role="status">{historyNotice}</p>}
        {selectionError && <p className="inline-error" role="alert">{selectionError}</p>}
      </section>
      <section className="history-section" ref={historyRef} aria-labelledby="history-title">
        <div className="section-heading"><div><h2 id="history-title">我的记录</h2><span className="heading-note">仅保存在当前浏览器，清除网站数据前请导出备份</span></div><div className="history-actions">
          <input type="file" ref={importRef} accept=".json,application/json" hidden onChange={event => {
            void importBackup(event.currentTarget.files?.[0]); event.currentTarget.value = "";
          }}/>
          <button className="text-button" disabled={selectionReadState !== "ready"} onClick={() => importRef.current?.click()}>导入备份</button>
          <button className="button button-quiet" disabled={!selections.length || selectionReadState !== "ready"} onClick={exportBackup}>导出备份</button>
        </div><span className="muted">{selectionReadState === "ready" ? `${selections.length} 份方案` : "数量暂不可用"}</span></div>
        {live && <p className="history-note">旧版共享记录已停止公开访问，历史数据保留在原数据库中。</p>}
        {historyError ? <p role="alert" className="inline-error">{historyError}</p> : historyNotice && <p role="status" className="history-note">{historyNotice}</p>}
        {selectionReadState !== "ready" ? <div className="empty-history" role="status"><div><strong>{selectionReadState === "loading" ? "正在读取记录" : "记录暂不可读取"}</strong><p>已有记录不会因本次读取失败而改变。</p>{selectionReadState === "failed" && <button className="text-button" onClick={() => void loadSelections()}>重试读取</button>}</div></div> : !selections.length ? <div className="empty-history"><span className="empty-history-icon" aria-hidden="true">＋</span><div><strong>从一个观察开始</strong><p>在上方选好号码并保存，或使用备份恢复记录。</p></div></div> : <div className="saved-list">{selections.map(item => <article className="saved-selection" key={item.id}><div className="saved-title"><span className={`saved-game ${item.game}`}>{names[item.game]}</span><h3>{item.title}</h3><small>{item.issue && !item.title.includes(item.issue) ? item.issue + "期 · " : ""}{formatTime(item.createdAt)}</small></div><div className="saved-numbers"><strong className="detail-front">{item.front.map(pad).join("  ")}</strong><span>+</span><strong className="detail-back">{item.back.map(pad).join("  ")}</strong></div><div className="saved-actions"><button className="text-button" onClick={() => { setMessage(""); setHistoryNotice(""); setGame(item.game); setFront([...item.front]); setBack([...item.back]); setTitle(item.title); setDraftIssue(item.issue ?? targets[item.game]?.issue ?? null); setPickNotice(""); selectionRef.current?.scrollIntoView({ behavior: "smooth" }); }}>载入</button><button className="text-button delete-button" onClick={() => removeSelection(item.id)} aria-label={`删除方案${item.title}`}>删除</button></div></article>)}</div>}
      </section>
      <footer className="site-footer"><p>图形、遗漏与重叠用于观察历史结构，没有已验证的预测优势。</p><div><span>原始来源</span><a href="https://view.lottery.sina.com.cn/lotto/pc_zst/index?lottoType=ssq&actionType=chzs&type=500&dpc=1" target="_blank" rel="noreferrer">新浪双色球</a><a href="https://view.lottery.sina.com.cn/lotto/pc_zst/index?lottoType=dlt&actionType=chzs&type=500&dpc=1" target="_blank" rel="noreferrer">新浪大乐透</a>{latest && <span>最新收录 {latest.issue}期</span>}</div></footer>
    </main>
  );
}
