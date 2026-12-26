/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import type { MemoryStarmap } from "./memory-starmap.ts";

const READ_ACTIONS = new Set(["list", "get"]);

export function registerStarmapTools(tools: any, starmaps: MemoryStarmap) {
  return tools.register({
    name: "manage_starmap",
    description:
      "管理记忆星图（跨会话星点与连线图）。仅在用户明确要求查看、生成或修改记忆星图，或需要星图规则组织跨会话联想时使用。" +
      "连线 confirmed=true 为实线（用户/宿主确认的关联，参与星图规则下的拓扑召回），false 为虚线建议（仅可视化）。跨会话记忆只有写入共享空间引用（shareToSpace/authorize）且当前会话加入对应空间后才会跨会话召回。" +
      "syncRecord=true 会把新正文写入目标会话长期记忆（1-500字，类型为经历）；修改关联星点正文 syncText=true 会修订原长期记忆，可能使引用它的日记按来源版本规则失效。" +
      "remove_node 默认只移出星图，archiveRecord=true 才会归档原记忆（可恢复）。",
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: {
          type: "string",
          enum: ["list", "get", "create", "generate", "add_node", "update_node", "remove_node", "add_edge", "remove_edge", "set_recall_mode"],
        },
        mapId: { type: "string", description: "星图ID（create/set_recall_mode 之外的操作必填）" },
        name: { type: "string", maxLength: 60 },
        description: { type: "string", maxLength: 200 },
        query: { type: "string", maxLength: 200, description: "种子词/主题：从相关记忆锚点向外生长出特定子星图" },
        seed: { type: "string", maxLength: 120, description: "随机种子：相同种子与相同输入得到可复现的星点取舍和三维布局" },
        targetCount: { type: "integer", minimum: 1, maximum: 500 },
        sessionIds: { type: "array", maxItems: 5, items: { type: "string" }, description: "取记忆的来源会话；省略时默认当前会话" },
        nodeId: { type: "string" },
        from: { type: "string" },
        to: { type: "string" },
        edgeId: { type: "string" },
        sessionId: { type: "string", description: "目标会话ID，省略时为当前会话" },
        refType: { type: "string", enum: ["record", "manual"] },
        refId: { type: "string", description: "关联的已有记忆记录或消息ID" },
        text: { type: "string", maxLength: 16000 },
        label: { type: "string", maxLength: 120 },
        kind: { type: "string", enum: ["fact", "event", "conclusion", "message", "diary", "core"] },
        edgeKind: { type: "string", enum: ["related", "cause", "evolves", "contradicts", "part-of"] },
        tags: { type: "array", maxItems: 6, items: { type: "string", maxLength: 24 } },
        weight: { type: "number", minimum: 0.1, maximum: 9 },
        note: { type: "string", maxLength: 200 },
        pinned: { type: "boolean", description: "恒星标记；关联记忆星点会同步置顶" },
        displayOnly: { type: "boolean", description: "仅展示不注入：参与星图连线和联想桥接，但不直接注入模型上下文" },
        confirmed: { type: "boolean" },
        syncRecord: { type: "boolean" },
        syncText: { type: "boolean" },
        shareToSpace: { type: "boolean" },
        authorize: { type: "boolean", description: "确认跨会话连线时是否同步把两端记忆分享进本星图的共享空间" },
        archiveRecord: { type: "boolean" },
        keepManual: { type: "boolean" },
        revision: { type: "integer", minimum: 1 },
        mode: { type: "string", enum: ["native", "starmap"] },
      },
      required: ["action"],
    },
    danger: "safe",
    run: async (args: any, session: any) => {
      if (!args || typeof args !== "object" || Array.isArray(args) || typeof args.action !== "string")
        throw Error("manage_starmap 参数无效");
      const config = await starmaps.getConfig();
      if (!config.enabled && !READ_ACTIONS.has(args.action))
        throw Error("记忆星图总开关未开启，请先在控制台「记忆管理 → 记忆星图」中启用星图。");
      const action = args.action;
      if (!READ_ACTIONS.has(action) && session?.transientContext)
        throw Error("本轮含临时资料，不能修改记忆星图");
      const sid = session?.id;
      switch (action) {
        case "list":
          return starmaps.listMaps();
        case "get": {
          if (!args.mapId) throw Error("缺少 mapId");
          const map = await starmaps.getMap(args.mapId, { viewerSession: sid });
          return {
            id: map.id, name: map.name, description: map.description, seed: map.seed, query: map.query,
            spaceId: map.spaceId, revision: map.revision,
            nodes: map.nodes.map((n: any) => ({
              id: n.id, session: n.session, refType: n.refType, refId: n.refId, label: n.label,
              text: n.liveText, tags: n.tags, weight: n.weight, pinned: n.pinned, displayOnly: n.displayOnly,
              source: n.source, crossSession: n.liveText !== undefined && n.session !== sid,
            })),
            edges: map.edges,
          };
        }
        case "create": {
          const targetSessions = Array.isArray(args.sessionIds) && args.sessionIds.length ? args.sessionIds : sid ? [sid] : [];
          if (!targetSessions.length) throw Error("缺少来源会话 sessionIds");
          return starmaps.createMap({
            name: args.name,
            description: args.description,
            query: args.query,
            seed: args.seed,
            targetCount: args.targetCount,
            sessionIds: targetSessions,
            joinSessions: sid ? [sid] : [],
          });
        }
        case "generate":
          if (!args.mapId) throw Error("缺少 mapId");
          return starmaps.regenerateMap(args.mapId, {
            query: args.query,
            seed: args.seed,
            targetCount: args.targetCount,
            sessionIds: args.sessionIds,
            keepManual: args.keepManual,
            revision: args.revision,
          });
        case "add_node": {
          if (!args.mapId) throw Error("缺少 mapId");
          const targetSession = args.sessionId || sid;
          if (!targetSession) throw Error("缺少目标会话 sessionId");
          return starmaps.addNode(args.mapId, {
            session: targetSession,
            refType: args.refType,
            refId: args.refId,
            text: args.text,
            label: args.label,
            kind: args.kind,
            tags: args.tags,
            weight: args.weight !== undefined ? Math.min(9, Math.max(1, args.weight)) : undefined,
            pinned: args.pinned,
            displayOnly: args.displayOnly,
            // Freeform text without an existing ref defaults to writing a long-term episode.
            syncRecord: args.syncRecord ?? (!args.refId && !!args.text),
            shareToSpace: args.shareToSpace ?? false,
          }, "host").then((map: any) => ({ id: map.id, revision: map.revision, nodeCount: map.nodes.length }));
        }
        case "update_node": {
          if (!args.mapId || !args.nodeId) throw Error("缺少 mapId 或 nodeId");
          const patch: any = {
            label: args.label, text: args.text, kind: args.kind, tags: args.tags,
            weight: args.weight !== undefined ? Math.min(9, Math.max(1, args.weight)) : undefined,
            pinned: args.pinned, displayOnly: args.displayOnly, confirmed: args.confirmed,
            syncText: args.syncText ?? (args.text !== undefined),
          };
          for (const key of Object.keys(patch)) if (patch[key] === undefined) delete patch[key];
          const map = await starmaps.updateNode(args.mapId, args.nodeId, patch, "host");
          return { id: map.id, revision: map.revision };
        }
        case "remove_node": {
          if (!args.mapId || !args.nodeId) throw Error("缺少 mapId 或 nodeId");
          await starmaps.removeNode(args.mapId, args.nodeId, { archiveRecord: args.archiveRecord === true });
          return { ok: true };
        }
        case "add_edge": {
          if (!args.mapId || !args.from || !args.to) throw Error("缺少 mapId、from 或 to");
          await starmaps.addEdge(args.mapId, {
            from: args.from, to: args.to,
            kind: args.edgeKind || "related",
            weight: args.weight !== undefined && args.weight <= 2 ? args.weight : 1,
            note: args.note,
            confirmed: args.confirmed ?? true,
            authorize: args.authorize ?? true,
          }, "host");
          return { ok: true };
        }
        case "remove_edge": {
          if (!args.mapId) throw Error("缺少 mapId");
          let edgeId = args.edgeId;
          if (!edgeId && args.from && args.to) {
            const map = await starmaps.getMap(args.mapId);
            edgeId = map.edges.find((e: any) => (e.from === args.from && e.to === args.to) || (e.from === args.to && e.to === args.from))?.id;
          }
          if (!edgeId) throw Error("未找到指定连线");
          await starmaps.removeEdge(args.mapId, edgeId);
          return { ok: true };
        }
        case "set_recall_mode": {
          if (!sid) throw Error("缺少当前会话上下文");
          if (args.mode !== "native" && args.mode !== "starmap") throw Error("mode 需为 native 或 starmap");
          await starmaps.setSessionRecallMode(sid, args.mode);
          return { session: sid, recall_mode: args.mode, enabled: config.enabled };
        }
        default:
          throw Error("不支持的星图操作：" + action);
      }
    },
  });
}
