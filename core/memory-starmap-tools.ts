/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 */
import type { MemoryStarmap } from "./memory-starmap.ts";

const READ_ACTIONS = new Set(["list", "get"]);

/**
 * Phase 1 host tool: read-only inspection plus non-authorizing suggestions.
 * No parameter from the model can grant, widen, revoke sharing, revise/archive original
 * memories, or change memberships/recall rules. All such actions require a console
 * preview + one-time user confirmation ticket.
 */
export function registerStarmapTools(tools: any, starmaps: MemoryStarmap) {
  return tools.register({
    name: "manage_starmap",
    description:
      "查看共享空间星图，或向用户提出关联/共享建议。只读与建议工具，不授予任何共享权限：" +
      "list/get 只返回调用会话所属成员空间内、且按主干权限可见的星图内容；未授权的会话名、星点标签、引用、连线与备注均不返回，跨会话连线仅表示关联，不扩大可见范围。" +
      "suggest_* 只写入引用与简短理由（不得包含可读记忆正文的任意连续 8 字片段），且逐条核对来源会话对引用的读取权限，由用户在控制台预览并确认后才会改变共享授权；" +
      "不可自行加入空间、发布记忆、改写或归档原记忆、切换召回规则。",
    schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: {
          type: "string",
          enum: ["list", "get", "suggest_share", "suggest_join", "suggest_revise", "suggest_edge"],
        },
        mapId: { type: "string", description: "星图ID（list 之外必填）" },
        kind: { type: "string", enum: ["related", "cause", "evolves", "contradicts", "part-of"], description: "suggest_edge 的关联类型" },
        spaceId: { type: "string", description: "目标共享空间ID（由控制台提供）" },
        sessionIds: { type: "array", maxItems: 10, items: { type: "string" }, description: "suggest_join 的目标会话ID" },
        refs: {
          type: "array",
          maxItems: 10,
          items: {
            type: "object",
            additionalProperties: false,
            properties: { session: { type: "string" }, record: { type: "string" } },
            required: ["session", "record"],
          },
          description: "已有记忆引用（session + record），不要粘贴正文",
        },
        reason: { type: "string", maxLength: 160, description: "简短建议理由，不要包含记忆正文" },
      },
      required: ["action"],
    },
    danger: "safe",
    run: async (args: any, session: any) => {
      if (!args || typeof args !== "object" || Array.isArray(args) || typeof args.action !== "string")
        throw Error("manage_starmap 参数无效");
      const action = args.action;
      const sid = session?.id;
      if (!READ_ACTIONS.has(action) && session?.transientContext)
        throw Error("本轮含临时资料，不能提交星图建议");
      switch (action) {
        case "list":
          return starmaps.listMaps(sid || "");
        case "get": {
          if (!args.mapId) throw Error("缺少 mapId");
          const map = await starmaps.getMap(args.mapId, sid || "");
          return {
            id: map.id, name: map.name, description: map.description,
            ...(map.seed ? { seed: map.seed } : {}),
            ...(map.query ? { query: map.query } : {}),
            spaceId: map.spaceId, space: map.space, revision: map.revision,
            sessionNames: map.sessionNames,
            nodes: map.nodes.map((n: any) => ({
              id: n.id, session: n.session, refId: n.refId, label: n.label, cluster: n.cluster,
              tags: n.tags, weight: n.weight, pinned: n.pinned, source: n.source,
              status: n.status, missing: n.missing,
              sharedInSpace: n.sharedInSpace, crossSession: map.live[n.id]?.crossSession ?? false,
              ...(map.live[n.id]?.text !== undefined ? { text: map.live[n.id].text } : {}),
            })),
            edges: map.edges,
          };
        }
        case "suggest_share":
        case "suggest_join":
        case "suggest_revise":
        case "suggest_edge": {
          if (!sid) throw Error("缺少当前会话上下文");
          const kind = action.slice("suggest_".length);
          return starmaps.suggest(sid, {
            kind,
            ...(args.mapId ? { mapId: String(args.mapId) } : {}),
            ...(args.spaceId ? { spaceId: String(args.spaceId) } : {}),
            ...(args.sessionIds ? { sessionIds: args.sessionIds } : {}),
            ...(args.refs ? { refs: args.refs } : {}),
            ...(args.kind ? { edgeKind: args.kind } : {}),
            reason: args.reason || "",
          });
        }
        default:
          throw Error("不支持的星图操作：" + action);
      }
    },
  });
}
