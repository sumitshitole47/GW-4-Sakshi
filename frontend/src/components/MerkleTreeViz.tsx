"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Fingerprint,
  GitMerge,
  Info,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import type {
  MerkleInclusionTrace,
  MerkleTraceStep,
  TamperTrace,
} from "@/lib/api";
import { useI18n } from "@/lib/i18n";

export interface MerkleTreeVizProps {
  trace: MerkleInclusionTrace | TamperTrace | null | undefined;
  mode?: "verified" | "tamper";
  title?: string;
  subtitle?: string;
  expectedRootHex?: string | null;
  foundRootHex?: string | null;
  compact?: boolean;
}

type NodeKind = "leaf" | "sibling" | "branch" | "root";

interface VizNode {
  id: string;
  kind: NodeKind;
  level: number;
  side: "left" | "right" | "center";
  x: number;
  y: number;
  w: number;
  h: number;
  shortLabel: string;
  badge: string;
  hash: string;
  meaningTitle: string;
  meaningBody: string;
  onActivePath: boolean;
  isTampered?: boolean;
  isMismatch?: boolean;
  isSingleLeafRoot?: boolean;
}

interface VizEdge {
  id: string;
  stepIndex: number;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  onActivePath: boolean;
  isTampered: boolean;
}

interface MergeLabel {
  id: string;
  x: number;
  y: number;
  stepIndex: number;
}

function isTamperTrace(
  trace: MerkleInclusionTrace | TamperTrace
): trace is TamperTrace {
  return "tampered_index" in trace;
}

function truncateHash(hash: string, head = 8, tail = 6): string {
  if (!hash) return "—";
  if (hash.length <= head + tail + 3) return hash;
  return `${hash.slice(0, head)}…${hash.slice(-tail)}`;
}

export function MerkleTreeViz({
  trace,
  mode = "verified",
  title,
  subtitle,
  expectedRootHex,
  foundRootHex,
  compact = false,
}: MerkleTreeVizProps) {
  const { t } = useI18n();
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const isTamper = mode === "tamper";

  const formatStepWord = (count: number) =>
    count === 1 ? t("merkle.stepOne") : t("merkle.stepMany", { count });

  const geom = useMemo(() => {
    if (compact) {
      return {
        svgW: 400,
        nodeW: 168,
        nodeH: 60,
        rootW: 256,
        rootH: 68,
        padX: 14,
        rowGap: 94,
        topPad: 34,
        bottomPad: 32,
      };
    }
    return {
      svgW: 640,
      nodeW: 230,
      nodeH: 64,
      rootW: 300,
      rootH: 72,
      padX: 34,
      rowGap: 102,
      topPad: 38,
      bottomPad: 34,
    };
  }, [compact]);

  const derived = useMemo(() => {
    if (!trace) return null;

    const { svgW, nodeW, nodeH, rootW, rootH, padX, rowGap, topPad, bottomPad } = geom;
    const leftX = padX;
    const rightX = svgW - padX - nodeW;
    const centerX = (svgW - rootW) / 2;

    const steps: MerkleTraceStep[] = Array.isArray(trace.steps) ? trace.steps : [];
    const tamper = isTamperTrace(trace);
    const leafIndex = tamper ? trace.tampered_index : trace.leaf_index;
    const treeSize = trace.tree_size ?? (steps.length === 0 ? 1 : undefined);
    const leafHash =
      trace.leaf_hash ?? (steps.length > 0 ? steps[0].current_hex : "");
    const computedRoot =
      trace.root_hash ??
      (steps.length > 0 ? steps[steps.length - 1].parent_hex : leafHash);

    const expectedRoot =
      expectedRootHex ?? (tamper ? trace.expected_root_hex ?? null : null);
    const foundRoot =
      foundRootHex ?? (tamper ? trace.db_root_hex ?? computedRoot : computedRoot);

    const rootMismatch =
      isTamper &&
      Boolean(
        (tamper && trace.root_mismatch) ||
          (expectedRoot &&
            foundRoot &&
            expectedRoot.toLowerCase() !== foundRoot.toLowerCase())
      );

    const nodes: VizNode[] = [];
    const edges: VizEdge[] = [];
    const merges: MergeLabel[] = [];

    if (steps.length === 0) {
      const totalH = topPad + rootH + bottomPad + 12;
      const singleNode: VizNode = {
        id: "root-single",
        kind: "root",
        level: 0,
        side: "center",
        x: centerX,
        y: topPad + 6,
        w: rootW,
        h: rootH,
        shortLabel: isTamper ? t("merkle.nodeTamperedRoot") : t("merkle.nodeSingleRoot"),
        badge: t("merkle.badgeSingle"),
        hash: foundRoot || leafHash,
        meaningTitle: isTamper
          ? t("merkle.meaningSingleTamperTitle")
          : t("merkle.meaningSingleTitle"),
        meaningBody: isTamper
          ? t("merkle.meaningSingleTamperBody")
          : t("merkle.meaningSingleBody"),
        onActivePath: true,
        isTampered: isTamper,
        isMismatch: rootMismatch,
        isSingleLeafRoot: true,
      };
      nodes.push(singleNode);
      return {
        nodes,
        edges,
        merges,
        svgW,
        svgHeight: totalH,
        stepCount: 0,
        leafIndex,
        treeSize,
        expectedRoot,
        foundRoot,
        rootMismatch,
        defaultNodeId: singleNode.id,
        animKey: `${mode}-${leafIndex}-${computedRoot}`,
      };
    }

    const totalRows = steps.length + 1;
    const svgHeight = topPad + rootH + steps.length * rowGap + bottomPad;
    const rowY = (rowIndexFromBottom: number) => {
      if (rowIndexFromBottom === steps.length) return topPad;
      const offsetFromTop = steps.length - rowIndexFromBottom;
      return topPad + rootH + (offsetFromTop - 1) * rowGap + (rowGap - nodeH);
    };

    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      const y = rowY(i);
      const siblingOnLeft = step.sibling_side === "left";
      const sibX = siblingOnLeft ? leftX : rightX;
      const curX = siblingOnLeft ? rightX : leftX;
      const curIsLeaf = i === 0;

      const curNode: VizNode = {
        id: curIsLeaf ? "leaf-0" : `branch-${i}`,
        kind: curIsLeaf ? "leaf" : "branch",
        level: step.level,
        side: siblingOnLeft ? "right" : "left",
        x: curX,
        y,
        w: nodeW,
        h: nodeH,
        shortLabel: curIsLeaf
          ? isTamper
            ? t("merkle.nodeTamperedLeaf")
            : t("merkle.nodeCitizenLeaf")
          : t("merkle.nodeBranch"),
        badge: curIsLeaf ? `0x00 · #${leafIndex}` : `0x01 · L${step.level}`,
        hash: curIsLeaf ? leafHash || step.current_hex : step.current_hex,
        meaningTitle: curIsLeaf
          ? isTamper
            ? t("merkle.meaningLeafTamperTitle")
            : t("merkle.meaningLeafTitle")
          : t("merkle.meaningBranchTitle"),
        meaningBody: curIsLeaf
          ? isTamper
            ? t("merkle.meaningLeafTamperBody")
            : t("merkle.meaningLeafBody")
          : t("merkle.meaningBranchBody"),
        onActivePath: true,
        isTampered: isTamper,
      };

      const sibNode: VizNode = {
        id: `sibling-${i}`,
        kind: "sibling",
        level: step.level,
        side: step.sibling_side,
        x: sibX,
        y,
        w: nodeW,
        h: nodeH,
        shortLabel: t("merkle.nodeSibling"),
        badge: siblingOnLeft ? t("merkle.badgeLeftSibling") : t("merkle.badgeRightSibling"),
        hash: step.sibling_hex,
        meaningTitle: t("merkle.meaningSiblingTitle"),
        meaningBody: t("merkle.meaningSiblingBody", {
          side: siblingOnLeft ? t("merkle.left") : t("merkle.right"),
          step: i + 1,
        }),
        onActivePath: false,
      };

      nodes.push(siblingOnLeft ? sibNode : curNode);
      nodes.push(siblingOnLeft ? curNode : sibNode);

      const nextY = rowY(i + 1);
      const nextIsRoot = i === steps.length - 1;
      const nextCurX = nextIsRoot
        ? centerX + rootW / 2
        : steps[i + 1].sibling_side === "left"
          ? rightX + nodeW / 2
          : leftX + nodeW / 2;
      const nextBottomY = nextY + (nextIsRoot ? rootH : nodeH);

      merges.push({
        id: `merge-${i}`,
        x: svgW / 2,
        y: (y + nextBottomY) / 2,
        stepIndex: i,
      });

      edges.push({
        id: `edge-cur-${i}`,
        stepIndex: i,
        fromX: curX + nodeW / 2,
        fromY: y,
        toX: nextCurX,
        toY: nextBottomY,
        onActivePath: true,
        isTampered: isTamper,
      });

      edges.push({
        id: `edge-sib-${i}`,
        stepIndex: i,
        fromX: sibX + nodeW / 2,
        fromY: y,
        toX: nextCurX,
        toY: nextBottomY,
        onActivePath: false,
        isTampered: false,
      });
    }

    const rootNodeY = rowY(totalRows - 1);
    const rootNode: VizNode = {
      id: "root-top",
      kind: "root",
      level: steps.length,
      side: "center",
      x: centerX,
      y: rootNodeY,
      w: rootW,
      h: rootH,
      shortLabel: isTamper
        ? rootMismatch
          ? t("merkle.nodeMismatchRoot")
          : t("merkle.nodeRecomputedRoot")
        : t("merkle.nodeSignedRoot"),
      badge: isTamper
        ? rootMismatch
          ? t("merkle.badgeExpectedNeFound")
          : t("merkle.badgeTamperedTop")
        : "0x01 · Ed25519",
      hash: foundRoot || computedRoot,
      meaningTitle: isTamper
        ? t("merkle.meaningRootTamperTitle")
        : t("merkle.meaningRootTitle"),
      meaningBody: isTamper
        ? t("merkle.meaningRootTamperBody")
        : t("merkle.meaningRootBody"),
      onActivePath: true,
      isTampered: isTamper,
      isMismatch: rootMismatch,
    };
    nodes.push(rootNode);

    return {
      nodes,
      edges,
      merges,
      svgW,
      svgHeight,
      stepCount: steps.length,
      leafIndex,
      treeSize,
      expectedRoot,
      foundRoot,
      rootMismatch,
      defaultNodeId: isTamper ? "root-top" : "leaf-0",
      animKey: `${mode}-${leafIndex}-${computedRoot}-${foundRoot}`,
    };
  }, [trace, geom, isTamper, mode, expectedRootHex, foundRootHex, t]);

  const activeNode = useMemo(() => {
    if (!derived) return null;
    const id = hoveredId ?? selectedId ?? derived.defaultNodeId;
    return derived.nodes.find((n) => n.id === id) ?? derived.nodes[0] ?? null;
  }, [derived, hoveredId, selectedId]);

  const handleCopy = async (node: VizNode) => {
    if (!node.hash) return;
    try {
      await navigator.clipboard.writeText(node.hash);
      setCopiedId(node.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === node.id ? null : prev));
      }, 1800);
    } catch {
      // Clipboard may be unavailable
    }
  };

  if (!trace || !derived) {
    return (
      <div className="rounded-[28px] border border-[#0B2E22]/10 bg-white p-6 text-center shadow-[0_12px_32px_-20px_rgba(11,46,34,0.16)]">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-[#F1F2EE] text-[#0B2E22]/60">
          <GitMerge className="h-5 w-5" />
        </div>
        <h3 className="font-display text-sm font-bold text-[#0B2E22]">
          {title ?? t("merkle.title")}
        </h3>
        <p className="mt-1 text-xs text-[#0B2E22]/60">{t("merkle.empty")}</p>
      </div>
    );
  }

  const accentHex = isTamper ? "#FF3B30" : "#14C8FF";

  return (
    <div className="flex flex-col overflow-hidden rounded-[28px] border border-[#0B2E22]/10 bg-white shadow-[0_18px_42px_-26px_rgba(11,46,34,0.22)]">
      {/* Header */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 border-b ${
          isTamper
            ? "border-[#FF3B30]/20 bg-[#2A0E0C] text-white"
            : "border-white/10 bg-[#0B2E22] text-white"
        } ${compact ? "px-4 py-3" : "px-5 py-3.5"}`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            {isTamper ? (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FF3B30] text-white">
                <ShieldAlert className="h-3.5 w-3.5" />
              </span>
            ) : (
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#E1FF04] text-[#0B2E22]">
                <ShieldCheck className="h-3.5 w-3.5" />
              </span>
            )}
            <h3 className="truncate font-display text-sm font-extrabold tracking-tight text-white">
              {title ??
                (isTamper ? t("merkle.tamperTitle") : t("merkle.verifiedTitle"))}
            </h3>
          </div>
          {subtitle && (
            <p className="mt-0.5 truncate pl-8 font-mono text-[10px] text-white/65">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5 font-mono text-[10px] font-bold">
          <span className="rounded-full border border-white/15 bg-white/10 px-2.5 py-0.5 text-white">
            #{derived.leafIndex}
          </span>
          <span
            className={`rounded-full px-2.5 py-0.5 ${
              isTamper
                ? "bg-[#FF3B30] text-white"
                : "bg-[#E1FF04] text-[#0B2E22]"
            }`}
          >
            {derived.stepCount === 0
              ? t("merkle.oneLeaf")
              : formatStepWord(derived.stepCount)}
          </span>
        </div>
      </div>

      {/* Plain-English Status Strip */}
      <div
        className={`flex items-center justify-between gap-2 border-b text-[11px] font-semibold ${
          compact ? "px-4 py-2" : "px-5 py-2.5"
        } ${
          isTamper
            ? "border-[#FF3B30]/20 bg-[#FF3B30]/10 text-[#B42318]"
            : "border-[#0B2E22]/8 bg-[#F1F2EE] text-[#0B2E22]"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2">
          {isTamper ? (
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#FF3B30]" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#15803D]" />
          )}
          <span className="truncate">
            {isTamper
              ? derived.rootMismatch
                ? t("merkle.statusTamperMismatch")
                : t("merkle.statusTamperBreak", { index: derived.leafIndex })
              : derived.stepCount === 0
                ? t("merkle.statusVerifiedZero")
                : t("merkle.statusVerified", {
                    steps: formatStepWord(derived.stepCount),
                  })}
          </span>
        </div>
        <span
          className={`hidden shrink-0 items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold sm:inline-flex ${
            isTamper
              ? "bg-[#FF3B30] text-white"
              : "bg-[#0B2E22] text-[#14C8FF]"
          }`}
        >
          {isTamper ? "FAULT TRACE" : "0x00 → 0x01"}
        </span>
      </div>

      {/* Split Root Comparison Header (Tamper mode) */}
      {isTamper && derived.expectedRoot && (
        <div className="grid gap-2.5 border-b border-[#0B2E22]/10 bg-white px-4 py-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-[#0B2E22]/12 bg-[#0B2E22] px-3 py-2 text-white">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold text-[#E1FF04]">
              <span>{t("merkle.expectedRoot")}</span>
              <Lock className="h-3 w-3" />
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] font-semibold text-white">
              {truncateHash(derived.expectedRoot, 10, 8)}
            </p>
          </div>
          <div className="rounded-2xl border border-[#FF3B30]/35 bg-[#FF3B30]/10 px-3 py-2">
            <div className="flex items-center justify-between font-mono text-[10px] font-bold text-[#FF3B30]">
              <span>{t("merkle.foundRoot")}</span>
              <AlertTriangle className="h-3 w-3" />
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] font-bold text-[#B42318]">
              {truncateHash(derived.foundRoot, 10, 8)}
            </p>
          </div>
        </div>
      )}

      {/* Animated Cryptographic SVG (bottom-up pathLength drawing) */}
      <div
        className={`relative sakshi-dot-grid bg-[#FAF9F6] ${
          compact ? "px-2.5 py-3" : "px-4 py-4"
        }`}
      >
        <svg
          key={derived.animKey}
          viewBox={`0 0 ${derived.svgW} ${derived.svgHeight}`}
          role="img"
          aria-label={
            isTamper
              ? "Merkle tree tamper trace diagram"
              : "Merkle tree inclusion proof diagram"
          }
          className="h-auto w-full select-none"
        >
          <defs>
            <filter id="sakshi-merkle-glow" x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="3" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter id="sakshi-card-shadow" x="-10%" y="-15%" width="120%" height="140%">
              <feDropShadow
                dx="0"
                dy="4"
                stdDeviation="5"
                floodColor="#0B2E22"
                floodOpacity="0.09"
              />
            </filter>
          </defs>

          <text
            x={geom.padX}
            y={18}
            fontSize="9"
            fontWeight="800"
            fill="#0B2E22"
            fillOpacity="0.5"
            letterSpacing="0.08em"
            className="font-mono"
          >
            {t("merkle.svgTopLabel")}
          </text>
          <text
            x={geom.padX}
            y={derived.svgHeight - 10}
            fontSize="9"
            fontWeight="800"
            fill="#0B2E22"
            fillOpacity="0.5"
            letterSpacing="0.08em"
            className="font-mono"
          >
            {t("merkle.svgLeafLabel")}
            {derived.treeSize ? ` · ${t("merkle.svgInLog", { count: derived.treeSize })}` : ""}
          </text>

          {/* Animated Edges (sibling first, then glowing active path upward) */}
          {derived.edges.map((edge) => {
            const midY = (edge.fromY + edge.toY) / 2;
            const d = `M ${edge.fromX} ${edge.fromY} C ${edge.fromX} ${midY}, ${edge.toX} ${midY}, ${edge.toX} ${edge.toY}`;
            const delay = 0.08 + edge.stepIndex * 0.22;

            if (!edge.onActivePath) {
              return (
                <motion.path
                  key={edge.id}
                  d={d}
                  fill="none"
                  stroke="#0B2E22"
                  strokeOpacity={0.2}
                  strokeWidth={1.6}
                  strokeDasharray="4 4"
                  strokeLinecap="round"
                  initial={{ pathLength: 0, opacity: 0 }}
                  animate={{ pathLength: 1, opacity: 1 }}
                  transition={{ duration: 0.45, delay: delay + 0.05, ease: "easeOut" }}
                />
              );
            }

            if (edge.isTampered) {
              return (
                <g key={edge.id}>
                  <motion.path
                    d={d}
                    fill="none"
                    stroke="#FF3B30"
                    strokeOpacity={0.25}
                    strokeWidth={6}
                    strokeLinecap="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1 }}
                    transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
                  />
                  <motion.path
                    d={d}
                    fill="none"
                    stroke="#FF3B30"
                    strokeWidth={2.8}
                    strokeDasharray="7 5"
                    strokeLinecap="round"
                    initial={{ pathLength: 0 }}
                    animate={{ pathLength: 1, strokeDashoffset: [0, -24] }}
                    transition={{
                      pathLength: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] },
                      strokeDashoffset: { duration: 1.2, repeat: Infinity, ease: "linear" },
                    }}
                  />
                </g>
              );
            }

            return (
              <g key={edge.id}>
                <motion.path
                  d={d}
                  fill="none"
                  stroke="#14C8FF"
                  strokeOpacity={0.35}
                  strokeWidth={6.5}
                  strokeLinecap="round"
                  filter="url(#sakshi-merkle-glow)"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
                />
                <motion.path
                  d={d}
                  fill="none"
                  stroke="#15803D"
                  strokeWidth={2.8}
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] }}
                />
                <motion.path
                  d={d}
                  fill="none"
                  stroke="#14C8FF"
                  strokeWidth={1.6}
                  strokeDasharray="10 26"
                  strokeLinecap="round"
                  initial={{ pathLength: 0, strokeDashoffset: 0 }}
                  animate={{ pathLength: 1, strokeDashoffset: -72 }}
                  transition={{
                    pathLength: { duration: 0.55, delay, ease: "easeOut" },
                    strokeDashoffset: { duration: 2.2, repeat: Infinity, ease: "linear" },
                  }}
                />
              </g>
            );
          })}

          {/* Merge pills */}
          {derived.merges.map((merge) => (
            <motion.g
              key={merge.id}
              transform={`translate(${merge.x}, ${merge.y})`}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.25, delay: 0.22 + merge.stepIndex * 0.22 }}
            >
              <rect
                x={compact ? -35 : -44}
                y={-10}
                width={compact ? 70 : 88}
                height={20}
                rx={10}
                fill={isTamper ? "#FF3B30" : "#0B2E22"}
              />
              <text
                x={0}
                y={3.5}
                textAnchor="middle"
                fontSize={compact ? "8" : "9"}
                fontWeight="700"
                fill={isTamper ? "#FFFFFF" : "#E1FF04"}
                className="font-mono"
              >
                {compact ? "HASH 0x01" : "SHA-256 · 0x01"}
              </text>
            </motion.g>
          ))}

          {/* Nodes */}
          {derived.nodes.map((node) => {
            const isSelected = activeNode?.id === node.id;
            const isRoot = node.kind === "root";
            const isLeaf = node.kind === "leaf";
            const isSibling = node.kind === "sibling";

            let fill = "#FFFFFF";
            let stroke = "rgba(11, 46, 34, 0.14)";
            let badgeBg = "#F1F2EE";
            let badgeText = "#0B2E22";
            let titleColor = "#0B2E22";
            let hashColor = "rgba(11, 46, 34, 0.65)";

            if (isRoot && !isTamper) {
              fill = "#0B2E22";
              stroke = "#E1FF04";
              badgeBg = "#E1FF04";
              badgeText = "#0B2E22";
              titleColor = "#FFFFFF";
              hashColor = "#14C8FF";
            } else if (isRoot && isTamper) {
              fill = "#2A0E0C";
              stroke = "#FF3B30";
              badgeBg = "#FF3B30";
              badgeText = "#FFFFFF";
              titleColor = "#FFFFFF";
              hashColor = "#FF9B95";
            } else if (isLeaf && isTamper) {
              fill = "#FFF1F0";
              stroke = "#FF3B30";
              badgeBg = "#FF3B30";
              badgeText = "#FFFFFF";
              titleColor = "#991B1B";
              hashColor = "#B42318";
            } else if (isLeaf && !isTamper) {
              fill = "#FFFFFF";
              stroke = "#14C8FF";
              badgeBg = "#0B2E22";
              badgeText = "#14C8FF";
              titleColor = "#0B2E22";
              hashColor = "#0B2E22";
            } else if (node.kind === "branch") {
              fill = isTamper ? "#FFF5F5" : "#FFFFFF";
              stroke = isTamper ? "#FF3B30" : "#15803D";
              badgeBg = isTamper ? "#FEE2E2" : "#E1FF04";
              badgeText = isTamper ? "#B42318" : "#0B2E22";
              titleColor = isTamper ? "#991B1B" : "#0B2E22";
              hashColor = isTamper ? "#B42318" : "#0B2E22";
            } else if (isSibling) {
              fill = "#FFFFFF";
              stroke = "rgba(11, 46, 34, 0.16)";
              badgeBg = "#F1F2EE";
              badgeText = "#0B2E22";
              titleColor = "#0B2E22";
              hashColor = "rgba(11, 46, 34, 0.6)";
            }

            const stepDelay = isLeaf
              ? 0.04
              : isRoot
                ? Math.min(0.85, 0.25 + derived.stepCount * 0.22)
                : 0.12 + node.level * 0.16;

            return (
              <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
                <motion.g
                  role="button"
                  tabIndex={0}
                  aria-label={`${node.shortLabel}: ${node.hash}`}
                  className="cursor-pointer outline-none"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  whileHover={{ y: -3 }}
                  transition={{
                    opacity: { duration: 0.3, delay: stepDelay },
                    y: { type: "spring", stiffness: 360, damping: 24, delay: 0 },
                  }}
                  onMouseEnter={() => setHoveredId(node.id)}
                  onMouseLeave={() => setHoveredId(null)}
                  onFocus={() => setHoveredId(node.id)}
                  onBlur={() => setHoveredId(null)}
                  onClick={() => setSelectedId(node.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(node.id);
                    }
                  }}
                >
                {/* Pulsing crimson halo on tampered leaf / single root */}
                {isTamper && (isLeaf || (isRoot && node.isSingleLeafRoot)) && (
                  <motion.rect
                    x={-5}
                    y={-5}
                    width={node.w + 10}
                    height={node.h + 10}
                    rx={20}
                    fill="none"
                    stroke="#FF3B30"
                    strokeWidth={2.5}
                    animate={{ opacity: [0.25, 0.95, 0.25] }}
                    transition={{ duration: 1.35, repeat: Infinity, ease: "easeInOut" }}
                  />
                )}

                {isSelected && (
                  <rect
                    x={-3.5}
                    y={-3.5}
                    width={node.w + 7}
                    height={node.h + 7}
                    rx={19}
                    fill="none"
                    stroke={isSibling ? "#0B2E22" : accentHex}
                    strokeWidth={2}
                    strokeOpacity={0.6}
                  />
                )}

                <rect
                  width={node.w}
                  height={node.h}
                  rx={16}
                  fill={fill}
                  stroke={stroke}
                  strokeWidth={isSelected || isRoot ? 2.1 : node.onActivePath ? 1.8 : 1.3}
                  filter="url(#sakshi-card-shadow)"
                />

                {/* Badge Pill */}
                <rect
                  x={10}
                  y={8}
                  width={Math.min(
                    node.w - (isRoot ? 76 : 20),
                    node.badge.length * (compact ? 5.1 : 5.6) + 16
                  )}
                  height={16}
                  rx={8}
                  fill={badgeBg}
                />
                <text
                  x={17}
                  y={19}
                  fontSize={compact ? "8" : "8.5"}
                  fontWeight="800"
                  fill={badgeText}
                  className="font-mono"
                >
                  {node.badge}
                </text>

                {isRoot && (
                  <text
                    x={node.w - 11}
                    y={19}
                    textAnchor="end"
                    fontSize={compact ? "8" : "8.5"}
                    fontWeight="800"
                    fill={isTamper ? "#FF6B63" : "#E1FF04"}
                    className="font-mono"
                  >
                    {isTamper ? t("merkle.badgeMismatch") : t("merkle.badgeLocked")}
                  </text>
                )}

                {/* Label */}
                <text
                  x={11}
                  y={compact ? 38 : 40}
                  fontSize={compact ? "10.5" : "11.5"}
                  fontWeight="800"
                  fill={titleColor}
                >
                  {node.shortLabel}
                </text>

                {/* Truncated hash */}
                <text
                  x={11}
                  y={node.h - 9}
                  fontSize={compact ? "9" : "10"}
                  fontWeight="600"
                  className="font-mono"
                  fill={hashColor}
                >
                  {truncateHash(node.hash, compact ? 8 : 11, compact ? 6 : 9)}
                </text>
                </motion.g>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Compact Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[#0B2E22]/8 bg-white px-4 py-2 text-[10px] font-semibold text-[#0B2E22]/70">
        <span className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: isTamper ? "#FF3B30" : "#14C8FF" }}
          />
          {isTamper ? t("merkle.legendBroken") : t("merkle.legendProof")}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block h-2.5 w-2.5 rounded-full border border-[#0B2E22]/30 bg-[#F1F2EE]" />
          {t("merkle.legendSibling")}
        </span>
        <span className="ml-auto font-mono text-[9.5px] text-[#0B2E22]/45">
          {t("merkle.legendHint")}
        </span>
      </div>

      {/* Node Inspector Callout */}
      {activeNode && (
        <div
          className={`border-t px-4 py-3.5 transition-colors ${
            activeNode.kind === "sibling"
              ? "border-[#0B2E22]/10 bg-[#F1F2EE]"
              : isTamper
                ? "border-[#FF3B30]/20 bg-[#FFF5F5]"
                : "border-[#0B2E22]/10 bg-[#0B2E22]/[0.03]"
          }`}
        >
          <div className="flex items-center gap-2">
            {activeNode.kind === "leaf" ? (
              <Fingerprint
                className={`h-4 w-4 shrink-0 ${
                  isTamper ? "text-[#FF3B30]" : "text-[#0B2E22]"
                }`}
              />
            ) : activeNode.kind === "root" ? (
              <Lock
                className={`h-4 w-4 shrink-0 ${
                  isTamper ? "text-[#FF3B30]" : "text-[#15803D]"
                }`}
              />
            ) : activeNode.kind === "sibling" ? (
              <Info className="h-4 w-4 shrink-0 text-[#0B2E22]/60" />
            ) : (
              <GitMerge
                className={`h-4 w-4 shrink-0 ${
                  isTamper ? "text-[#FF3B30]" : "text-[#15803D]"
                }`}
              />
            )}
            <h4 className="truncate font-display text-xs font-extrabold text-[#0B2E22]">
              {activeNode.meaningTitle}
            </h4>
          </div>
          <p className="mt-1 text-[11px] leading-relaxed text-[#0B2E22]/75">
            {activeNode.meaningBody}
          </p>

          <div className="mt-2.5 flex items-center gap-2 rounded-full border border-[#0B2E22]/12 bg-white px-3 py-1.5">
            <code className="min-w-0 flex-1 truncate font-mono text-[10px] font-bold text-[#0B2E22]">
              {truncateHash(activeNode.hash, 12, 10)}
            </code>
            <button
              type="button"
              onClick={() => void handleCopy(activeNode)}
              className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full bg-[#F1F2EE] px-2.5 py-0.5 text-[10px] font-bold text-[#0B2E22] transition hover:bg-[#0B2E22] hover:text-[#E1FF04]"
              title={activeNode.hash}
            >
              {copiedId === activeNode.id ? (
                <>
                  <Check className="h-3 w-3" />
                  <span>{t("common.copied")}</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>{t("common.copy")}</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default MerkleTreeViz;
