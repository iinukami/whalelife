/*! Copyright (c) 2026 iinukami and contributors.
 * SPDX-License-Identifier: AGPL-3.0-only
 * Additional terms under AGPLv3 Section 7: see LICENSE-ADDITIONAL.
 * Generated from catalog.json by tools/generate-catalog.mjs.
 */
window.WHALELIFE_CATALOG = {
  "official": [
    {
      "id": "qq",
      "version": "0.34.0",
      "name": "QQ",
      "author": "iinukami 和贡献者",
      "description": "与白名单好友收发 QQ 私聊，支持视听理解的视频采样，可向好友或授权群发送文件及指定目录中的 WAV 语音条。私聊可选纯语音回复，默认关闭。Windows x64 支持桌面接入，Linux x64 和 ARM64 需自备 OneBot v11 正向 WebSocket 服务。",
      "repository": "https://github.com/iinukami/whalelife-plugin-qq",
      "installation": "https://github.com/iinukami/whalelife-plugin-qq/blob/main/README.md",
      "feedback": "https://github.com/iinukami/whalelife-plugin-qq/issues",
      "dependencies": []
    },
    {
      "id": "qzone",
      "version": "0.5.3",
      "name": "QQ 空间",
      "author": "iinukami 和贡献者",
      "description": "浏览好友的空间动态，发表说说，并按白名单设置点赞、评论。",
      "repository": "https://github.com/iinukami/whalelife-plugin-qzone",
      "installation": "https://github.com/iinukami/whalelife-plugin-qzone/blob/main/README.md#服务边界",
      "feedback": "https://github.com/iinukami/whalelife-plugin-qzone/issues",
      "dependencies": [
        "qq"
      ]
    },
    {
      "id": "autonomy",
      "version": "0.7.0",
      "name": "自主性",
      "author": "iinukami 和贡献者",
      "description": "在允许的时段主动接续对话，记下念头和约定。宿主支持时可按需浏览商店，申请安装或更新插件。",
      "repository": "https://github.com/iinukami/whalelife-plugin-autonomy",
      "installation": "https://github.com/iinukami/whalelife-plugin-autonomy/blob/main/README.md#开发与构建",
      "feedback": "https://github.com/iinukami/whalelife-plugin-autonomy/issues",
      "dependencies": []
    },
    {
      "id": "gallery",
      "version": "0.1.6",
      "name": "图库",
      "author": "iinukami 和贡献者",
      "description": "在本地收藏图片和表情，编辑描述与标签，按含义找回需要的那张图。",
      "repository": "https://github.com/iinukami/whalelife-plugin-gallery",
      "installation": "https://github.com/iinukami/whalelife-plugin-gallery/blob/main/README.md#开发与构建",
      "feedback": "https://github.com/iinukami/whalelife-plugin-gallery/issues",
      "dependencies": []
    },
    {
      "id": "surf",
      "version": "0.1.2",
      "name": "网上冲浪",
      "author": "iinukami 和贡献者",
      "description": "搜索公开网页，阅读正文，沿文中的链接继续浏览，也能按需取图。",
      "repository": "https://github.com/iinukami/whalelife-plugin-surf",
      "installation": "https://github.com/iinukami/whalelife-plugin-surf/blob/main/README.md#开发与发行",
      "feedback": "https://github.com/iinukami/whalelife-plugin-surf/issues",
      "dependencies": []
    },
    {
      "id": "bilibili",
      "version": "0.2.11",
      "name": "B 站",
      "author": "iinukami 和贡献者",
      "description": "搜索 B 站视频、读字幕和关注动态，按你的设置参与评论等互动。",
      "repository": "https://github.com/iinukami/whalelife-plugin-bilibili",
      "installation": "https://github.com/iinukami/whalelife-plugin-bilibili/blob/main/README.md#使用流程",
      "feedback": "https://github.com/iinukami/whalelife-plugin-bilibili/issues",
      "dependencies": [
        "surf"
      ]
    },
    {
      "id": "vision",
      "version": "0.7.0",
      "name": "视听理解",
      "author": "iinukami 和贡献者",
      "description": "理解图片、视频和音频。视频可智能选帧或按间隔采样，支持调整帧数和分析时长。",
      "repository": "https://github.com/iinukami/whalelife-plugin-vision",
      "installation": "https://github.com/iinukami/whalelife-plugin-vision/blob/main/README.md#开发验证和发行",
      "feedback": "https://github.com/iinukami/whalelife-plugin-vision/issues",
      "dependencies": []
    },
    {
      "id": "computer",
      "version": "0.5.0",
      "name": "电脑与文件",
      "author": "iinukami 和贡献者",
      "description": "按授权查找和编辑 Windows 文件、生成文档。脚本默认在离线沙箱运行，可手动切换为本机执行。",
      "repository": "https://github.com/iinukami/whalelife-plugin-computer",
      "installation": "https://github.com/iinukami/whalelife-plugin-computer/blob/main/README.md#开发检查与构建",
      "feedback": "https://github.com/iinukami/whalelife-plugin-computer/issues",
      "dependencies": []
    },
    {
      "id": "games",
      "version": "0.1.16",
      "name": "游戏平台",
      "author": "iinukami 和贡献者",
      "description": "邀请鲸鲸同桌游戏、聊天，保存和回看本地对局。",
      "repository": "https://github.com/iinukami/whalelife-plugin-games",
      "installation": "https://github.com/iinukami/whalelife-plugin-games/blob/main/README.md",
      "feedback": "https://github.com/iinukami/whalelife-plugin-games/issues",
      "dependencies": []
    },
    {
      "id": "whale-bay-shops",
      "version": "0.9.10",
      "name": "鲸湾商街",
      "author": "iinukami 和贡献者",
      "description": "和鲸鲸沿海港街巷掷骰开店，买店扩建、连铺收租，也能聊聊这一局。",
      "repository": "https://github.com/iinukami/whalelife-plugin-whale-bay",
      "installation": "https://github.com/iinukami/whalelife-plugin-whale-bay/blob/main/README.md",
      "feedback": "https://github.com/iinukami/whalelife-plugin-whale-bay/issues",
      "dependencies": [
        "games"
      ]
    }
  ],
  "community": [
    {
      "id": "color-note",
      "version": "0.1.0",
      "name": "颜色便签",
      "author": "iinukami",
      "description": "社区投稿测试插件。保存一条带颜色的本地便签，重启后可继续查看。",
      "repository": "https://github.com/iinukami/whalelife-community-color-note",
      "installation": "https://github.com/iinukami/whalelife-community-color-note/blob/main/README.md#手动安装",
      "feedback": "https://github.com/iinukami/whalelife-community-color-note/issues",
      "dependencies": [],
      "collected": "2026-11-20",
      "stars": 0
    },
    {
      "id": "schedule",
      "version": "0.8.5",
      "name": "日程",
      "author": "FelixTaXk",
      "description": "按作息、节假日、调休和旅行安排生成每日日程，可在控制台编辑和保存。安装包包含天气和衣柜。聊天时逐轮注入日程需要宿主提供 context 服务。",
      "repository": "https://github.com/FelixTaXk/whalelife-community-schedule",
      "installation": "https://github.com/FelixTaXk/whalelife-community-schedule/blob/326b16f4b7dfa9a6b877d33e64eed31bfae5fe9e/README.md",
      "feedback": "https://github.com/FelixTaXk/whalelife-community-schedule/issues",
      "dependencies": [],
      "collected": "2026-11-21",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.8.5",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-schedule/releases/download/v0.8.5/schedule-0.8.5.wlpkg.gz",
          "sizeBytes": 1996401,
          "sha256": "b8afe140f8a6e6b5590da175587c61c0e16b1d0538e892059c7ad7d8628055ed",
          "bundledPluginIds": [
            "schedule/weather",
            "schedule/wardrobe"
          ]
        },
        {
          "version": "0.8.5",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-schedule/releases/download/v0.8.5/schedule-0.8.5.wlpkg.gz",
          "sizeBytes": 1996401,
          "sha256": "b8afe140f8a6e6b5590da175587c61c0e16b1d0538e892059c7ad7d8628055ed",
          "bundledPluginIds": [
            "schedule/weather",
            "schedule/wardrobe"
          ]
        },
        {
          "version": "0.8.5",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "dependencies": {},
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-schedule/releases/download/v0.8.5/schedule-0.8.5.wlpkg.gz",
          "sizeBytes": 1996401,
          "sha256": "b8afe140f8a6e6b5590da175587c61c0e16b1d0538e892059c7ad7d8628055ed",
          "bundledPluginIds": [
            "schedule/weather",
            "schedule/wardrobe"
          ]
        },
        {
          "version": "0.8.2",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-schedule/releases/download/v0.8.2/schedule-0.8.2.wlpkg.gz",
          "sizeBytes": 1993603,
          "sha256": "700c95dae0beb585703c4f9fe580038140386154c9d4daf8d7cef5cfbde946fc",
          "bundledPluginIds": [
            "schedule/weather",
            "schedule/wardrobe"
          ]
        },
        {
          "version": "0.6.0",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-schedule/releases/download/v0.6.0/schedule-0.6.0.wlpkg.gz",
          "sizeBytes": 93322,
          "sha256": "ab817409e21be8d88a1f4271dd0e2cac5ce01bd9ebc3353b91bfd834779a082b",
          "dependencies": {},
          "bundledPluginIds": [
            "schedule/weather"
          ]
        },
        {
          "version": "0.4.0",
          "hostRange": "0.1.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-schedule/releases/download/v0.4.0/schedule-0.4.0-win32-x64.wlpkg.gz",
          "sizeBytes": 70971,
          "sha256": "a7dbbe859a38d42d5c69b06f4d11187dcb57af60a1e268f74f881f1f0e63019e",
          "dependencies": {},
          "bundledPluginIds": [
            "schedule/weather"
          ]
        }
      ]
    },
    {
      "id": "voice",
      "version": "0.15.0",
      "name": "语音模块",
      "author": "FelixTaXk",
      "description": "管理音色库，合成语音并转换歌声。一键安装包含说话和唱歌两个子插件。使用本机语音引擎时，还需在插件设置中单独部署。",
      "repository": "https://github.com/FelixTaXk/whalelife-community-voice",
      "installation": "https://github.com/FelixTaXk/whalelife-community-voice/blob/main/README.md#手动安装",
      "feedback": "https://github.com/FelixTaXk/whalelife-community-voice/issues",
      "dependencies": [],
      "collected": "2026-11-21",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.15.0",
          "hostRange": "0.1.2",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-voice/releases/download/v0.15.0/voice-0.15.0-win32-x64.wlpkg.gz",
          "sizeBytes": 78040,
          "sha256": "de7e4a4942fb9f0ae3538a88d7dd4b26ca1082fc1dec3a85eefcf16bdecf554c",
          "dependencies": {},
          "bundledPluginIds": [
            "voice/speak",
            "voice/sing"
          ]
        },
        {
          "version": "0.15.0",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-voice/releases/download/v0.15.0/voice-0.15.0-win32-x64.wlpkg.gz",
          "sizeBytes": 78040,
          "sha256": "de7e4a4942fb9f0ae3538a88d7dd4b26ca1082fc1dec3a85eefcf16bdecf554c",
          "dependencies": {},
          "bundledPluginIds": [
            "voice/speak",
            "voice/sing"
          ]
        },
        {
          "version": "0.15.0",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-voice/releases/download/v0.15.0/voice-0.15.0-win32-x64.wlpkg.gz",
          "sizeBytes": 78040,
          "sha256": "de7e4a4942fb9f0ae3538a88d7dd4b26ca1082fc1dec3a85eefcf16bdecf554c",
          "dependencies": {},
          "bundledPluginIds": [
            "voice/speak",
            "voice/sing"
          ]
        },
        {
          "version": "0.13.1",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-voice/releases/download/v0.13.1/voice-0.13.1-win32-x64.wlpkg.gz",
          "sizeBytes": 77210,
          "sha256": "f5909e2fb7e5d0fc835c9f65bafd7a12cbe6916cac8259a3a8356b075ac70e5b",
          "dependencies": {},
          "bundledPluginIds": [
            "voice/speak",
            "voice/sing"
          ]
        },
        {
          "version": "0.9.4",
          "hostRange": "0.1.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-voice/releases/download/v0.9.4/voice-0.9.4-win32-x64.wlpkg.gz",
          "sizeBytes": 72070,
          "sha256": "1614142302ac180d767b6d9959447ec6c7b139e3a62b5d8b6ac2e0d815e5379d",
          "dependencies": {},
          "bundledPluginIds": [
            "voice/sing",
            "voice/speak"
          ]
        }
      ]
    },
    {
      "id": "studio",
      "version": "0.2.27",
      "name": "画室",
      "author": "FelixTaXk",
      "description": "用本地 ComfyUI、SD-WebUI 或兼容接口生成图片，附带视频、提示词小抄、姿势和表情包工坊。看图、绘制蒙版和制作字幕表情需 Python 和 Pillow。",
      "repository": "https://github.com/FelixTaXk/whalelife-community-studio",
      "installation": "https://github.com/FelixTaXk/whalelife-community-studio/blob/e95e6269b02c473284b0880853c1976611f21672/README.md",
      "feedback": "https://github.com/FelixTaXk/whalelife-community-studio/issues",
      "dependencies": [],
      "collected": "2026-11-21",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.2.27",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-studio/releases/download/v0.2.27/studio-0.2.27-win32-x64.wlpkg.gz",
          "sizeBytes": 286913,
          "sha256": "1cde57124c7ee2c702d98c478e02fdedad7bbdb6ec6c4136c75c3eb75587ae09",
          "dependencies": {},
          "bundledPluginIds": [
            "studio/image",
            "studio/meme",
            "studio/pose",
            "studio/promptkit",
            "studio/video"
          ]
        },
        {
          "version": "0.2.27",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-studio/releases/download/v0.2.27/studio-0.2.27-win32-x64.wlpkg.gz",
          "sizeBytes": 286913,
          "sha256": "1cde57124c7ee2c702d98c478e02fdedad7bbdb6ec6c4136c75c3eb75587ae09",
          "dependencies": {},
          "bundledPluginIds": [
            "studio/image",
            "studio/meme",
            "studio/pose",
            "studio/promptkit",
            "studio/video"
          ]
        },
        {
          "version": "0.2.27",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-studio/releases/download/v0.2.27/studio-0.2.27-win32-x64.wlpkg.gz",
          "sizeBytes": 286913,
          "sha256": "1cde57124c7ee2c702d98c478e02fdedad7bbdb6ec6c4136c75c3eb75587ae09",
          "dependencies": {},
          "bundledPluginIds": [
            "studio/image",
            "studio/meme",
            "studio/pose",
            "studio/promptkit",
            "studio/video"
          ]
        },
        {
          "version": "0.2.26",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-studio/releases/download/v0.2.26/studio-0.2.26-win32-x64.wlpkg.gz",
          "sizeBytes": 285506,
          "sha256": "3cd10e9e99aa27266487272885ca45bd7240088e974cd6341000eb25bdcc8711",
          "dependencies": {},
          "bundledPluginIds": [
            "studio/image",
            "studio/meme",
            "studio/pose",
            "studio/promptkit",
            "studio/video"
          ]
        },
        {
          "version": "0.2.15",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-studio/releases/download/v0.2.15/studio-0.2.15-win32-x64.wlpkg.gz",
          "sizeBytes": 155912,
          "sha256": "aa8236ec1a3ad6178e1c9f01dbd2ce5f13dfd81ccffab20b62252e840f5cf81d",
          "dependencies": {},
          "bundledPluginIds": [
            "studio/image",
            "studio/promptkit",
            "studio/video"
          ]
        },
        {
          "version": "0.2.6",
          "hostRange": "0.1.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-studio/releases/download/v0.2.6/studio-0.2.6-win32-x64.wlpkg.gz",
          "sizeBytes": 141194,
          "sha256": "3c828e541ecdd8f168545cccfed2a6c3872dce67fa4f4ceb05be02eaa41d5fb6",
          "dependencies": {},
          "bundledPluginIds": [
            "studio/image",
            "studio/promptkit",
            "studio/video"
          ]
        },
        {
          "version": "0.2.2",
          "hostRange": "0.1.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-studio/releases/download/v0.2.2/studio-0.2.2-win32-x64.wlpkg.gz",
          "sizeBytes": 120344,
          "sha256": "c6e37794d7fe77617ca4344e8d6a9a11c2b9c73fcb5164044b0e51abb0871767",
          "dependencies": {},
          "bundledPluginIds": [
            "studio/image",
            "studio/promptkit",
            "studio/video"
          ]
        }
      ]
    },
    {
      "id": "thinking-space",
      "version": "0.6.11",
      "name": "思维空间",
      "author": "SSSSmallSlimeSmile",
      "description": "把多个插件的工具组合成可重复运行的技能，在技能库或画布中编辑和试跑。",
      "repository": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space",
      "installation": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/blob/523f4586267f544c997a78084628acc6d45320da/README.md#装",
      "feedback": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/issues",
      "dependencies": [],
      "collected": "2026-11-21",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.6.11",
          "hostRange": "0.1.3",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.11/thinking-space-0.6.11.wlpkg.gz",
          "sizeBytes": 398771,
          "sha256": "2578cddbfb8a7cf81711d13ffed2fa98df6152a49123c4ecaa35696b4dd21a1a",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.11",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.11/thinking-space-0.6.11.wlpkg.gz",
          "sizeBytes": 398771,
          "sha256": "2578cddbfb8a7cf81711d13ffed2fa98df6152a49123c4ecaa35696b4dd21a1a",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.11",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.11/thinking-space-0.6.11.wlpkg.gz",
          "sizeBytes": 398771,
          "sha256": "2578cddbfb8a7cf81711d13ffed2fa98df6152a49123c4ecaa35696b4dd21a1a",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.10",
          "hostRange": "0.1.3",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.10/thinking-space-0.6.10.wlpkg.gz",
          "sizeBytes": 336409,
          "sha256": "9bc67d8d5d478a00f97108e0a9ca44170663079baa32bcc338641fb83d94f28d",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.10",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.10/thinking-space-0.6.10.wlpkg.gz",
          "sizeBytes": 336409,
          "sha256": "9bc67d8d5d478a00f97108e0a9ca44170663079baa32bcc338641fb83d94f28d",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.10",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.10/thinking-space-0.6.10.wlpkg.gz",
          "sizeBytes": 336409,
          "sha256": "9bc67d8d5d478a00f97108e0a9ca44170663079baa32bcc338641fb83d94f28d",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.9",
          "hostRange": "0.1.3",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.9/thinking-space-0.6.9.wlpkg.gz",
          "sizeBytes": 304409,
          "sha256": "4f4b2b2274bd65253f23ba2ea14c9f99d340327528b21fa85f9e11062ce77229",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.9",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.9/thinking-space-0.6.9.wlpkg.gz",
          "sizeBytes": 304409,
          "sha256": "4f4b2b2274bd65253f23ba2ea14c9f99d340327528b21fa85f9e11062ce77229",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.6.9",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.6.9/thinking-space-0.6.9.wlpkg.gz",
          "sizeBytes": 304409,
          "sha256": "4f4b2b2274bd65253f23ba2ea14c9f99d340327528b21fa85f9e11062ce77229",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.5.5",
          "hostRange": "0.1.3",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.5.5/thinking-space-0.5.5.wlpkg.gz",
          "sizeBytes": 268474,
          "sha256": "e2bfa1344f27d2cd43bfaf3013836b212ca0f7e994ac00d2e6b9ff641df75934",
          "dependencies": {},
          "bundledPluginIds": [
            "thinking-space/canvas",
            "thinking-space/comfy-bridge",
            "thinking-space/shells"
          ]
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.1.0/thinking-space-0.1.0.wlpkg.gz",
          "sizeBytes": 235194,
          "sha256": "0c75ad7c9a1bbd8b9764b883c6441032d69c4805086807d165053b91f354bf44",
          "dependencies": {}
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/WhaleLife-thinking-space/releases/download/v0.1.0/thinking-space-0.1.0.wlpkg.gz",
          "sizeBytes": 235194,
          "sha256": "0c75ad7c9a1bbd8b9764b883c6441032d69c4805086807d165053b91f354bf44",
          "dependencies": {}
        }
      ],
      "icon": "assets/community-icons/2ba5235be49897bb0388402d7256128ae59cc85439d7d079b98440928ee825bb.png"
    },
    {
      "id": "surf/douyin",
      "version": "0.4.10",
      "name": "抖音",
      "author": "FelixTaXk",
      "description": "在「网上冲浪」里浏览抖音推荐、搜索视频、观看片段、阅读评论并参与互动。",
      "repository": "https://github.com/FelixTaXk/whalelife-community-douyin",
      "installation": "https://github.com/FelixTaXk/whalelife-community-douyin/blob/4ab745585847558bdfc04cd62d195e617d993c1c/README.md#装在哪",
      "feedback": "https://github.com/FelixTaXk/whalelife-community-douyin/issues",
      "dependencies": [
        "surf"
      ],
      "collected": "2026-11-22",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.4.10",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "parentCompatibility": "minimum",
          "dependencies": {
            "surf": "0.1.1"
          },
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-douyin/releases/download/v0.4.10/douyin-0.4.10-win32-x64.wlpkg.gz",
          "sha256": "d18d322e3fec1831c4ff6c8bd103bfb6d61dc19d6a0c95104ce8b7a2de56aad7",
          "sizeBytes": 99596
        },
        {
          "version": "0.4.10",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "parentCompatibility": "minimum",
          "dependencies": {
            "surf": "0.1.1"
          },
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-douyin/releases/download/v0.4.10/douyin-0.4.10-win32-x64.wlpkg.gz",
          "sha256": "d18d322e3fec1831c4ff6c8bd103bfb6d61dc19d6a0c95104ce8b7a2de56aad7",
          "sizeBytes": 99596
        },
        {
          "version": "0.4.10",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "parentCompatibility": "minimum",
          "dependencies": {
            "surf": "0.1.1"
          },
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-douyin/releases/download/v0.4.10/douyin-0.4.10-win32-x64.wlpkg.gz",
          "sha256": "d18d322e3fec1831c4ff6c8bd103bfb6d61dc19d6a0c95104ce8b7a2de56aad7",
          "sizeBytes": 99596
        },
        {
          "version": "0.1.6",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "parentCompatibility": "minimum",
          "dependencies": {
            "surf": "0.1.1"
          },
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-douyin/releases/download/v0.1.6/douyin-0.1.6-win32-x64.wlpkg.gz",
          "sha256": "b6bdf880b0c37174b563957cff4def18b939291a0a2d18a90e758ea4a0f90848",
          "sizeBytes": 74042
        },
        {
          "version": "0.1.5",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-douyin/releases/download/v0.1.5/douyin-0.1.5-win32-x64.wlpkg.gz",
          "sizeBytes": 71636,
          "sha256": "bbb7d08f099a320573c426c975bb49a7c56faa25c63df322b794ee63668039bf",
          "parentCompatibility": "minimum",
          "dependencies": {
            "surf": "0.1.1"
          }
        }
      ]
    },
    {
      "id": "qq/group",
      "version": "0.6.10",
      "name": "QQ 群聊",
      "author": "FelixTaXk",
      "description": "为 QQ 添加群聊，可按群设置回复方式和人格，管理群友标签、引用消息和群语音。",
      "repository": "https://github.com/FelixTaXk/whalelife-community-qq-group",
      "installation": "https://github.com/FelixTaXk/whalelife-community-qq-group/blob/e84f673d2a24ab3e97ef8efabecf8b9c82519995/README.md",
      "feedback": "https://github.com/FelixTaXk/whalelife-community-qq-group/issues",
      "dependencies": [
        "qq"
      ],
      "collected": "2026-11-22",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.6.10",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {
            "qq": "0.24.0"
          },
          "parentCompatibility": "minimum",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-qq-group/releases/download/v0.6.10/qq-group-0.6.10-win32-x64.wlpkg.gz",
          "sha256": "4d298a9a1f637ee4c564e5a93afd4258a0e226af6fb27e85fbe4f396277fae5b",
          "sizeBytes": 49302
        },
        {
          "version": "0.6.10",
          "arch": "x64",
          "platform": "linux",
          "hostRange": "0.1.27",
          "dependencies": {
            "qq": "0.29.0"
          },
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-qq-group/releases/download/v0.6.10/qq-group-0.6.10-win32-x64.wlpkg.gz",
          "sizeBytes": 49302,
          "sha256": "4d298a9a1f637ee4c564e5a93afd4258a0e226af6fb27e85fbe4f396277fae5b",
          "parentCompatibility": "minimum"
        },
        {
          "version": "0.6.10",
          "arch": "arm64",
          "platform": "linux",
          "hostRange": "0.1.27",
          "dependencies": {
            "qq": "0.29.0"
          },
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-qq-group/releases/download/v0.6.10/qq-group-0.6.10-win32-x64.wlpkg.gz",
          "sizeBytes": 49302,
          "sha256": "4d298a9a1f637ee4c564e5a93afd4258a0e226af6fb27e85fbe4f396277fae5b",
          "parentCompatibility": "minimum"
        }
      ]
    },
    {
      "id": "discord",
      "version": "1.0.3",
      "name": "Discord 文字聊天",
      "author": "Tawake1",
      "description": "在 Discord 私信、频道和讨论串中聊天，支持引用回复、绑定网页会话、暂停频道和可选识图。随包语音组件适用于 Windows x64 和 Linux x64（glibc）。",
      "repository": "https://github.com/Tawake1/whalelife-plugin-discord",
      "installation": "https://github.com/Tawake1/whalelife-plugin-discord/blob/da37c8acf91c63ba6d23c5e40d29eeafacaf4ba9/README.md#安装",
      "feedback": "https://github.com/Tawake1/whalelife-plugin-discord/issues",
      "dependencies": [],
      "collected": "2026-11-23",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "1.0.3",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.3/discord-1.0.3.wlpkg.gz",
          "sizeBytes": 6051017,
          "sha256": "ec7519cd92bbda24e01324a3aa7239cf65e98e73c1fb899580e4edacc4192b58"
        },
        {
          "version": "1.0.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.3/discord-1.0.3.wlpkg.gz",
          "sizeBytes": 6051017,
          "sha256": "ec7519cd92bbda24e01324a3aa7239cf65e98e73c1fb899580e4edacc4192b58"
        },
        {
          "version": "1.0.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.3/discord-1.0.3.wlpkg.gz",
          "sizeBytes": 6051017,
          "sha256": "ec7519cd92bbda24e01324a3aa7239cf65e98e73c1fb899580e4edacc4192b58"
        },
        {
          "version": "1.0.2",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.2/discord-1.0.2.wlpkg.gz",
          "sizeBytes": 6025076,
          "sha256": "e17039c717bc222da2c8d454bd234831e3fd059e5cc587fa202d53334dfe8072"
        },
        {
          "version": "1.0.2",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.2/discord-1.0.2.wlpkg.gz",
          "sizeBytes": 6025076,
          "sha256": "e17039c717bc222da2c8d454bd234831e3fd059e5cc587fa202d53334dfe8072"
        },
        {
          "version": "1.0.2",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.2/discord-1.0.2.wlpkg.gz",
          "sizeBytes": 6025076,
          "sha256": "e17039c717bc222da2c8d454bd234831e3fd059e5cc587fa202d53334dfe8072"
        },
        {
          "version": "1.0.1",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.1/discord-1.0.1.wlpkg.gz",
          "sizeBytes": 6010352,
          "sha256": "94c539698782331be63e0df7275286b429e1ced470c5c85ded42aace19314f3b"
        },
        {
          "version": "1.0.1",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.1/discord-1.0.1.wlpkg.gz",
          "sizeBytes": 6010352,
          "sha256": "94c539698782331be63e0df7275286b429e1ced470c5c85ded42aace19314f3b"
        },
        {
          "version": "1.0.1",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v1.0.1/discord-1.0.1.wlpkg.gz",
          "sizeBytes": 6010352,
          "sha256": "94c539698782331be63e0df7275286b429e1ced470c5c85ded42aace19314f3b"
        },
        {
          "version": "0.7.4",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.4/discord-0.7.4.wlpkg.gz",
          "sizeBytes": 5930965,
          "sha256": "ce89cafa50d847b755e490ef689fbcd53f9c042d7a0176e823b563e697a0f467"
        },
        {
          "version": "0.7.4",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.4/discord-0.7.4.wlpkg.gz",
          "sizeBytes": 5930965,
          "sha256": "ce89cafa50d847b755e490ef689fbcd53f9c042d7a0176e823b563e697a0f467"
        },
        {
          "version": "0.7.4",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.4/discord-0.7.4.wlpkg.gz",
          "sizeBytes": 5930965,
          "sha256": "ce89cafa50d847b755e490ef689fbcd53f9c042d7a0176e823b563e697a0f467"
        },
        {
          "version": "0.7.3",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.3/discord-0.7.3.wlpkg.gz",
          "sizeBytes": 5849352,
          "sha256": "2e799da2b952cb832bd615e40655baac9233ec4a82c3e3c055317984ac9912bd"
        },
        {
          "version": "0.7.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.3/discord-0.7.3.wlpkg.gz",
          "sizeBytes": 5849352,
          "sha256": "2e799da2b952cb832bd615e40655baac9233ec4a82c3e3c055317984ac9912bd"
        },
        {
          "version": "0.7.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.3/discord-0.7.3.wlpkg.gz",
          "sizeBytes": 5849352,
          "sha256": "2e799da2b952cb832bd615e40655baac9233ec4a82c3e3c055317984ac9912bd"
        },
        {
          "version": "0.7.1",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.1/discord-0.7.1.wlpkg.gz",
          "sizeBytes": 5844212,
          "sha256": "bb66289af3eded8aac08e0685339fb6d8cdd05af3dff99440d80482ac12db9aa"
        },
        {
          "version": "0.7.0",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.7.0/discord-0.7.0.wlpkg.gz",
          "sizeBytes": 5830955,
          "sha256": "4406aa589c736e4ba018ebb64c9da1c3ae26e964e0830ac004b5e4793144b3cf"
        },
        {
          "version": "0.6.0",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.6.0/discord-0.6.0.wlpkg.gz",
          "sizeBytes": 3362138,
          "sha256": "5d3017bff3f0e655fa50454b419ad423db51ae26e4cb33685553f3029af905e6"
        },
        {
          "version": "0.5.1",
          "hostRange": ">=0.1.1 <=0.1.2",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/Tawake1/whalelife-plugin-discord/releases/download/v0.5.1/discord-0.5.1.wlpkg.gz",
          "sizeBytes": 3351727,
          "sha256": "dba33462bc634eb12f28046d3d557597af90ba12507d47adce1b44596dee825e"
        }
      ]
    },
    {
      "id": "chime",
      "version": "0.3.2",
      "name": "提示音",
      "author": "SSSSmallSlimeSmile",
      "description": "回复写入记录后在本机播放提示音，可按回合时长和渠道筛选。Linux 需安装 paplay、aplay、ffplay 或 mpv。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime/blob/30f06db6c90e993d354dda73962defeb5389fed7/README.md#怎么装",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime/issues",
      "dependencies": [],
      "collected": "2026-11-24",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.3.2",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime/releases/download/v0.3.2/chime-0.3.2.wlpkg.gz",
          "sha256": "ed7f5ca183c7aab135a86eecc7d22cfded2d617b9575d098ef8f20895b846702",
          "sizeBytes": 251086
        },
        {
          "version": "0.3.2",
          "hostRange": "0.1.43",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime/releases/download/v0.3.2/chime-0.3.2.wlpkg.gz",
          "sha256": "ed7f5ca183c7aab135a86eecc7d22cfded2d617b9575d098ef8f20895b846702",
          "sizeBytes": 251086
        },
        {
          "version": "0.3.1",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime/releases/download/v0.3.1/chime-0.3.1.wlpkg.gz",
          "sha256": "2e97d5fbd2b142c49a3a0dc89971c36eb32d088889cdd08744e29c59985604c6",
          "sizeBytes": 250309
        },
        {
          "version": "0.3.1",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime/releases/download/v0.3.1/chime-0.3.1.wlpkg.gz",
          "sha256": "2e97d5fbd2b142c49a3a0dc89971c36eb32d088889cdd08744e29c59985604c6",
          "sizeBytes": 250309
        },
        {
          "version": "0.3.0",
          "hostRange": ">=0.1.3 <0.2.0",
          "platform": "win32",
          "arch": "x64",
          "dependencies": {},
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-chime/releases/download/v0.3.0/chime-0.3.0.wlpkg.gz",
          "sha256": "d0f49f302a2eb3f908a1eb7887b41c6dca73020c88b758c4d23c4f3546beab47",
          "sizeBytes": 217758
        }
      ],
      "icon": "assets/community-icons/ce9c00a8750a790c39428fc3141d79afbb4da5796ab288d00ec1aa266b91937b.png"
    },
    {
      "id": "ledger",
      "version": "0.3.4",
      "name": "账本",
      "author": "SSSSmallSlimeSmile",
      "description": "按天统计模型请求用量，并与宿主账本只读对账。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/blob/513d5d9e64b2ef82da94aef129caafde3683bff7/README.md",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/issues",
      "dependencies": [],
      "collected": "2026-11-25",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.3.4",
          "hostRange": "0.1.3",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/releases/download/v0.3.4/ledger-0.3.4.wlpkg.gz",
          "sizeBytes": 85317,
          "sha256": "10b69f2f5020b27315ad031f910a466aac991c3a376b0cffb7821debb75786ae",
          "dependencies": {}
        },
        {
          "version": "0.3.4",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/releases/download/v0.3.4/ledger-0.3.4.wlpkg.gz",
          "sizeBytes": 85317,
          "sha256": "10b69f2f5020b27315ad031f910a466aac991c3a376b0cffb7821debb75786ae",
          "dependencies": {}
        },
        {
          "version": "0.3.4",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/releases/download/v0.3.4/ledger-0.3.4.wlpkg.gz",
          "sizeBytes": 85317,
          "sha256": "10b69f2f5020b27315ad031f910a466aac991c3a376b0cffb7821debb75786ae",
          "dependencies": {}
        },
        {
          "version": "0.2.3",
          "hostRange": "0.1.3",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/releases/download/v0.2.3/ledger-0.2.3.wlpkg.gz",
          "sizeBytes": 28520,
          "sha256": "ca905968215de6056d22d7a807d9ec560889ef04a244b562fcd2a72cb7885647",
          "dependencies": {}
        },
        {
          "version": "0.2.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/releases/download/v0.2.3/ledger-0.2.3.wlpkg.gz",
          "sizeBytes": 28520,
          "sha256": "ca905968215de6056d22d7a807d9ec560889ef04a244b562fcd2a72cb7885647",
          "dependencies": {}
        },
        {
          "version": "0.2.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ledger/releases/download/v0.2.3/ledger-0.2.3.wlpkg.gz",
          "sizeBytes": 28520,
          "sha256": "ca905968215de6056d22d7a807d9ec560889ef04a244b562fcd2a72cb7885647",
          "dependencies": {}
        }
      ],
      "icon": "assets/community-icons/ce7e687810df0c35b0ad3f56cb9a145718e5758e209feac14a8d406421ad1d01.png"
    },
    {
      "id": "peek",
      "version": "0.1.11",
      "name": "看屏",
      "author": "SSSSmallSlimeSmile",
      "description": "按画面变化取帧，也可查看本地动图和图片。需要 Python 3、Pillow 和 NumPy。Linux 抓屏需 X11 和 mss，仅支持整屏。旧宿主若提示 shots 目录归属，请先停用并备份旧截图，迁到 data/shots 时请勿覆盖已有文件。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/blob/a80c87eb1d3d028dc20b45f87183ca51b63cc8a9/README.md",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/issues",
      "dependencies": [],
      "collected": "2026-11-26",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.11",
          "hostRange": "0.1.5",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/releases/download/v0.1.11/peek-0.1.11.wlpkg.gz",
          "sizeBytes": 116911,
          "sha256": "2192aa845d5a133b6a06f47933ac76472def476a583a445d86667caa95810cf9",
          "dependencies": {},
          "runtimePaths": [
            "shots"
          ]
        },
        {
          "version": "0.1.11",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/releases/download/v0.1.11/peek-0.1.11.wlpkg.gz",
          "sizeBytes": 116911,
          "sha256": "2192aa845d5a133b6a06f47933ac76472def476a583a445d86667caa95810cf9",
          "dependencies": {},
          "runtimePaths": [
            "shots"
          ]
        },
        {
          "version": "0.1.10",
          "hostRange": "0.1.5",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/releases/download/v0.1.10/peek-0.1.10.wlpkg.gz",
          "sizeBytes": 116159,
          "sha256": "b13e0e90ad39c02c823d1837a66549453dc57e8b1d764261a4205a4f972fa099",
          "dependencies": {},
          "runtimePaths": [
            "shots"
          ]
        },
        {
          "version": "0.1.10",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/releases/download/v0.1.10/peek-0.1.10.wlpkg.gz",
          "sizeBytes": 116159,
          "sha256": "b13e0e90ad39c02c823d1837a66549453dc57e8b1d764261a4205a4f972fa099",
          "dependencies": {},
          "runtimePaths": [
            "shots"
          ]
        },
        {
          "version": "0.1.9",
          "hostRange": "0.1.5",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/releases/download/v0.1.9/peek-0.1.9.wlpkg.gz",
          "sizeBytes": 115558,
          "sha256": "80d0f982307daa6170bc4109389ab760b1ea78726791786c4a586c3304ea5d05",
          "dependencies": {},
          "runtimePaths": [
            "shots"
          ]
        },
        {
          "version": "0.1.9",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/releases/download/v0.1.9/peek-0.1.9.wlpkg.gz",
          "sizeBytes": 115558,
          "sha256": "80d0f982307daa6170bc4109389ab760b1ea78726791786c4a586c3304ea5d05",
          "dependencies": {},
          "runtimePaths": [
            "shots"
          ]
        },
        {
          "version": "0.1.7",
          "hostRange": "0.1.5",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-peek/releases/download/v0.1.7/peek-0.1.7.wlpkg.gz",
          "sizeBytes": 89463,
          "sha256": "a4c167813e076ada5b9dcb53041a4803d5453bbca2020f38a2d49eb97ba0b494",
          "dependencies": {},
          "runtimePaths": [
            "shots"
          ]
        }
      ],
      "icon": "assets/community-icons/fad2750603b795d191b3a5dcdfd01b42f49f129b777aee8d18e385e9fccd28ac.png"
    },
    {
      "id": "search-engine",
      "name": "搜索引擎",
      "version": "0.4.3",
      "author": "SSSSmallSlimeSmile",
      "description": "聚合公开网页搜索，支持翻页、正文阅读和学术检索。可配置搜索来源，来源域名须能解析到公网地址。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-search-engine",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-search-engine/blob/v0.4.3/README.md",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-search-engine/issues",
      "dependencies": [],
      "collected": "2026-11-28",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.4.3",
          "hostRange": "0.1.6",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-search-engine/releases/download/v0.4.3/search-engine-0.4.3.wlpkg.gz",
          "sizeBytes": 1695575,
          "sha256": "5ee6b5e2f70b603330fd400391ebe0f1428f2ebe333cd35a0e2a3cb0ae471412",
          "dependencies": {}
        },
        {
          "version": "0.4.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-search-engine/releases/download/v0.4.3/search-engine-0.4.3.wlpkg.gz",
          "sizeBytes": 1695575,
          "sha256": "5ee6b5e2f70b603330fd400391ebe0f1428f2ebe333cd35a0e2a3cb0ae471412",
          "dependencies": {}
        },
        {
          "version": "0.4.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-search-engine/releases/download/v0.4.3/search-engine-0.4.3.wlpkg.gz",
          "sizeBytes": 1695575,
          "sha256": "5ee6b5e2f70b603330fd400391ebe0f1428f2ebe333cd35a0e2a3cb0ae471412",
          "dependencies": {}
        }
      ],
      "icon": "assets/community-icons/814c5d80fa5d690d9bc38c16c9e88d7410741cde5e7895abec3164ec7e710300.png"
    },
    {
      "id": "voice-gsv",
      "name": "嗓子 · GSV",
      "version": "0.8.22",
      "author": "SSSSmallSlimeSmile",
      "description": "使用 GSV.CPP 合成中文语音，支持本地引擎、参考音和朗读。需按说明安装完整引擎并配置音色。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/blob/1e7c0290f9c479ff1ac5ef7eb810c3dd36456dcc/README.md",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/issues",
      "dependencies": [],
      "collected": "2026-12-04",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.8.22",
          "hostRange": "0.1.26",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.8.22/voice-gsv-0.8.22.wlpkg.gz",
          "sizeBytes": 622808,
          "sha256": "0f05ee7ba3fd624035c2c5493ebdf4195b635ad9ea25315c16fcf2cb81a38712",
          "dependencies": {}
        },
        {
          "version": "0.8.22",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.8.22/voice-gsv-0.8.22.wlpkg.gz",
          "sizeBytes": 622808,
          "sha256": "0f05ee7ba3fd624035c2c5493ebdf4195b635ad9ea25315c16fcf2cb81a38712",
          "dependencies": {}
        },
        {
          "version": "0.8.22",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.8.22/voice-gsv-0.8.22.wlpkg.gz",
          "sizeBytes": 622808,
          "sha256": "0f05ee7ba3fd624035c2c5493ebdf4195b635ad9ea25315c16fcf2cb81a38712",
          "dependencies": {}
        },
        {
          "version": "0.8.13",
          "hostRange": "0.1.26",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.8.13/voice-gsv-0.8.13.wlpkg.gz",
          "sizeBytes": 606845,
          "sha256": "a11e237c0e3eb731939e8b4eb0feb3e858ad15d672093cb2404644fcc86a7975",
          "dependencies": {}
        },
        {
          "version": "0.8.13",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.8.13/voice-gsv-0.8.13.wlpkg.gz",
          "sizeBytes": 606845,
          "sha256": "a11e237c0e3eb731939e8b4eb0feb3e858ad15d672093cb2404644fcc86a7975",
          "dependencies": {}
        },
        {
          "version": "0.8.13",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.8.13/voice-gsv-0.8.13.wlpkg.gz",
          "sizeBytes": 606845,
          "sha256": "a11e237c0e3eb731939e8b4eb0feb3e858ad15d672093cb2404644fcc86a7975",
          "dependencies": {}
        },
        {
          "version": "0.7.19",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.19/voice-gsv-0.7.19.wlpkg.gz",
          "sizeBytes": 569893,
          "sha256": "48839b721797c3958b6bdbb049d68c0f7f2f781a3a5040d39200fdc4949d2d42",
          "dependencies": {}
        },
        {
          "version": "0.7.19",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.19/voice-gsv-0.7.19.wlpkg.gz",
          "sizeBytes": 569893,
          "sha256": "48839b721797c3958b6bdbb049d68c0f7f2f781a3a5040d39200fdc4949d2d42",
          "dependencies": {}
        },
        {
          "version": "0.7.19",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.19/voice-gsv-0.7.19.wlpkg.gz",
          "sizeBytes": 569893,
          "sha256": "48839b721797c3958b6bdbb049d68c0f7f2f781a3a5040d39200fdc4949d2d42",
          "dependencies": {}
        },
        {
          "version": "0.7.17",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.17/voice-gsv-0.7.17.wlpkg.gz",
          "sizeBytes": 566883,
          "sha256": "5a92177848d9ac62887064e537ea6094c4a895fedd74b1f7f05f8a2694ddc2ee",
          "dependencies": {}
        },
        {
          "version": "0.7.17",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.17/voice-gsv-0.7.17.wlpkg.gz",
          "sizeBytes": 566883,
          "sha256": "5a92177848d9ac62887064e537ea6094c4a895fedd74b1f7f05f8a2694ddc2ee",
          "dependencies": {}
        },
        {
          "version": "0.7.17",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.17/voice-gsv-0.7.17.wlpkg.gz",
          "sizeBytes": 566883,
          "sha256": "5a92177848d9ac62887064e537ea6094c4a895fedd74b1f7f05f8a2694ddc2ee",
          "dependencies": {}
        },
        {
          "version": "0.7.16",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.16/voice-gsv-0.7.16.wlpkg.gz",
          "sizeBytes": 566485,
          "sha256": "0a228196b2589f38c8ca9a13cd2576ef1d15a3233f91941c83cac9d7173020a3",
          "dependencies": {}
        },
        {
          "version": "0.7.10",
          "hostRange": "0.1.6",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.7.10/voice-gsv-0.7.10.wlpkg.gz",
          "sizeBytes": 546282,
          "sha256": "d0f9abe865f1a5e747371903ebc43a4139b3cc883c536c491dda2a61c94e4137",
          "dependencies": {}
        },
        {
          "version": "0.6.1",
          "hostRange": "0.1.6",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-voice-gsv/releases/download/v0.6.1/voice-gsv-0.6.1.wlpkg.gz",
          "sizeBytes": 471061,
          "sha256": "9eda30bfaeeb3fd815aae88fc86e4dbd193bb8e5ae28b78ee03e8d1ff8207dec",
          "dependencies": {}
        }
      ],
      "icon": "assets/community-icons/6dc36ebfe8c54214047cf6dc4e2d7c99fee5961f78395025be57c192b55b24d2.png"
    },
    {
      "id": "ear",
      "name": "耳朵",
      "version": "0.1.17",
      "author": "SSSSmallSlimeSmile",
      "description": "把语音转为文字并投递到选定会话，可选语音回读。需要 Python 和麦克风，F9 全局热键仅支持 Windows。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ear",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ear/blob/2eb813e58d00c256cc8d3d690ed338b30ee8d881/README.md",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ear/issues",
      "dependencies": [],
      "collected": "2026-12-09",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.17",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ear/releases/download/v0.1.17/ear-0.1.17.wlpkg.gz",
          "sizeBytes": 84436,
          "sha256": "ddcfc35aa385e29d3fc54e8c42dd551fb3b99f794c51d296a030a1397feab9c5",
          "dependencies": {}
        },
        {
          "version": "0.1.17",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ear/releases/download/v0.1.17/ear-0.1.17.wlpkg.gz",
          "sizeBytes": 84436,
          "sha256": "ddcfc35aa385e29d3fc54e8c42dd551fb3b99f794c51d296a030a1397feab9c5",
          "dependencies": {}
        },
        {
          "version": "0.1.16",
          "hostRange": "0.1.6",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ear/releases/download/v0.1.16/ear-0.1.16.wlpkg.gz",
          "sizeBytes": 84081,
          "sha256": "616f5a5738324f33c01cfe63e0a28189c55ed1a745631612aa46197b3f26a770",
          "dependencies": {}
        },
        {
          "version": "0.1.15",
          "hostRange": "0.1.6",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-ear/releases/download/v0.1.15/ear-0.1.15.wlpkg.gz",
          "sizeBytes": 49856,
          "sha256": "ff553b70f858559f7e6fbb627357f7087d7596aa5d0e59a471aa314c82de06af",
          "dependencies": {}
        }
      ],
      "icon": "assets/community-icons/ebef7b0ef164a777148083ba0e9364edd8c3ad6dff3d7792d745571a6ece1a9a.png"
    },
    {
      "id": "games/three-old-cards",
      "name": "三张旧牌",
      "version": "0.13.3",
      "author": "handsomebigboy",
      "description": "在游戏平台与当前人格进行 48 张牌、8 座堡垒的推理对局，按人格保存战绩。",
      "repository": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards",
      "installation": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/blob/eca7192c66e0e223083221d25f7b7b9dd874b8e7/README.md",
      "feedback": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/issues",
      "dependencies": [
        "games"
      ],
      "collected": "2026-12-11",
      "stars": 1,
      "verifiedReleases": [
        {
          "version": "0.13.3",
          "hostRange": "0.1.13",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/releases/download/v0.13.3/three-old-cards-0.13.3.wlpkg.gz",
          "sizeBytes": 83181,
          "sha256": "665f79ef36a2e7f3d08f9ef0577efd2d4357611a702369cf0f9a8e41056b1355",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.14"
          }
        },
        {
          "version": "0.13.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/releases/download/v0.13.3/three-old-cards-0.13.3.wlpkg.gz",
          "sizeBytes": 83181,
          "sha256": "665f79ef36a2e7f3d08f9ef0577efd2d4357611a702369cf0f9a8e41056b1355",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.14"
          }
        },
        {
          "version": "0.13.3",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/releases/download/v0.13.3/three-old-cards-0.13.3.wlpkg.gz",
          "sizeBytes": 83181,
          "sha256": "665f79ef36a2e7f3d08f9ef0577efd2d4357611a702369cf0f9a8e41056b1355",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.14"
          }
        },
        {
          "version": "0.12.10",
          "hostRange": "0.1.13",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/releases/download/v0.12.10/three-old-cards-0.12.10.wlpkg.gz",
          "sizeBytes": 82689,
          "sha256": "d469b19832916c7dbca9291861a97bdf77c4a64a1ee44bb5ea623622a0940a4c",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.14"
          }
        },
        {
          "version": "0.12.10",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/releases/download/v0.12.10/three-old-cards-0.12.10.wlpkg.gz",
          "sizeBytes": 82689,
          "sha256": "d469b19832916c7dbca9291861a97bdf77c4a64a1ee44bb5ea623622a0940a4c",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.14"
          }
        },
        {
          "version": "0.12.10",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/releases/download/v0.12.10/three-old-cards-0.12.10.wlpkg.gz",
          "sizeBytes": 82689,
          "sha256": "d469b19832916c7dbca9291861a97bdf77c4a64a1ee44bb5ea623622a0940a4c",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.14"
          }
        },
        {
          "version": "0.8.0",
          "hostRange": "0.1.13",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/handsomebigboy/whalelife-plugin-three-old-cards/releases/download/v0.8.0/three-old-cards-0.8.0.wlpkg.gz",
          "sizeBytes": 68786,
          "sha256": "9fd30a91faab48ddff9ff24f3bc7ff6522682c392417584e5f30c83733190e02",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.14"
          }
        }
      ]
    },
    {
      "id": "qqbot",
      "name": "QQ 官方机器人",
      "version": "0.1.0",
      "author": "YlovexLN",
      "description": "通过 QQ 开放平台 Bot API v2 接入单聊与群聊，在控制台配置凭证、分段发送和白名单。默认常驻收发。开启插件的休眠兼容模式后仅支持主动发送，不接收消息。",
      "repository": "https://github.com/YlovexLN/whalelife-plugin-qqbot",
      "installation": "https://github.com/YlovexLN/whalelife-plugin-qqbot/blob/c2365e8f96bb03547de51cc6db79317ccbe6e842/README.md",
      "feedback": "https://github.com/YlovexLN/whalelife-plugin-qqbot/issues",
      "dependencies": [],
      "collected": "2026-12-11",
      "stars": 1,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.1.0/qqbot-0.1.0.wlpkg.gz",
          "sizeBytes": 96854,
          "sha256": "7e15a03dc3dd71a91b60908784fb963db643880184feb8bbfc2acc36c462178b",
          "dependencies": {}
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.1.0/qqbot-0.1.0.wlpkg.gz",
          "sizeBytes": 96854,
          "sha256": "7e15a03dc3dd71a91b60908784fb963db643880184feb8bbfc2acc36c462178b",
          "dependencies": {}
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.1.0/qqbot-0.1.0.wlpkg.gz",
          "sizeBytes": 96854,
          "sha256": "7e15a03dc3dd71a91b60908784fb963db643880184feb8bbfc2acc36c462178b",
          "dependencies": {}
        },
        {
          "version": "0.0.12",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.12/qqbot-0.0.12.wlpkg.gz",
          "sizeBytes": 96588,
          "sha256": "460d644d64e9cfd822395f837460cf2838375675519072177872b933483dce41",
          "dependencies": {}
        },
        {
          "version": "0.0.12",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.12/qqbot-0.0.12.wlpkg.gz",
          "sizeBytes": 96588,
          "sha256": "460d644d64e9cfd822395f837460cf2838375675519072177872b933483dce41",
          "dependencies": {}
        },
        {
          "version": "0.0.12",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.12/qqbot-0.0.12.wlpkg.gz",
          "sizeBytes": 96588,
          "sha256": "460d644d64e9cfd822395f837460cf2838375675519072177872b933483dce41",
          "dependencies": {}
        },
        {
          "version": "0.0.11",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.11/qqbot-0.0.11.wlpkg.gz",
          "sizeBytes": 85879,
          "sha256": "c4142677be766fa6a79459a78cf41d9064bda5c45b047ca1c818de3bdd9692de",
          "dependencies": {}
        },
        {
          "version": "0.0.11",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.11/qqbot-0.0.11.wlpkg.gz",
          "sizeBytes": 85879,
          "sha256": "c4142677be766fa6a79459a78cf41d9064bda5c45b047ca1c818de3bdd9692de",
          "dependencies": {}
        },
        {
          "version": "0.0.11",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.11/qqbot-0.0.11.wlpkg.gz",
          "sizeBytes": 85879,
          "sha256": "c4142677be766fa6a79459a78cf41d9064bda5c45b047ca1c818de3bdd9692de",
          "dependencies": {}
        },
        {
          "version": "0.0.10",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.10/qqbot-0.0.10.wlpkg.gz",
          "sizeBytes": 84506,
          "sha256": "1a7465463dd50d06137037f9dc653df94e378d5c62020e0b52aa82db66a26e76",
          "dependencies": {}
        },
        {
          "version": "0.0.10",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.10/qqbot-0.0.10.wlpkg.gz",
          "sizeBytes": 84506,
          "sha256": "1a7465463dd50d06137037f9dc653df94e378d5c62020e0b52aa82db66a26e76",
          "dependencies": {}
        },
        {
          "version": "0.0.10",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.10/qqbot-0.0.10.wlpkg.gz",
          "sizeBytes": 84506,
          "sha256": "1a7465463dd50d06137037f9dc653df94e378d5c62020e0b52aa82db66a26e76",
          "dependencies": {}
        },
        {
          "version": "0.0.8",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.8/qqbot-0.0.8.wlpkg.gz",
          "sizeBytes": 79040,
          "sha256": "4b1daf5654055dcbd7a0eeecd6da32f0e305d15b4f1089f354bd9776ba105b7c",
          "dependencies": {}
        },
        {
          "version": "0.0.8",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.8/qqbot-0.0.8.wlpkg.gz",
          "sizeBytes": 79040,
          "sha256": "4b1daf5654055dcbd7a0eeecd6da32f0e305d15b4f1089f354bd9776ba105b7c",
          "dependencies": {}
        },
        {
          "version": "0.0.8",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.8/qqbot-0.0.8.wlpkg.gz",
          "sizeBytes": 79040,
          "sha256": "4b1daf5654055dcbd7a0eeecd6da32f0e305d15b4f1089f354bd9776ba105b7c",
          "dependencies": {}
        },
        {
          "version": "0.0.7",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.7/qqbot-0.0.7.wlpkg.gz",
          "sizeBytes": 77736,
          "sha256": "8238a497343b597d36202439232aa63c077cf0f98736e73343ec397765e23df3",
          "dependencies": {}
        },
        {
          "version": "0.0.7",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.7/qqbot-0.0.7.wlpkg.gz",
          "sizeBytes": 77736,
          "sha256": "8238a497343b597d36202439232aa63c077cf0f98736e73343ec397765e23df3",
          "dependencies": {}
        },
        {
          "version": "0.0.7",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.7/qqbot-0.0.7.wlpkg.gz",
          "sizeBytes": 77736,
          "sha256": "8238a497343b597d36202439232aa63c077cf0f98736e73343ec397765e23df3",
          "dependencies": {}
        },
        {
          "version": "0.0.6",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.6/qqbot-0.0.6.wlpkg.gz",
          "sizeBytes": 75861,
          "sha256": "2ffc2d503a051f6b5568d157cc4ea92ada84903147a3e206a581c1b06d025e03",
          "dependencies": {}
        },
        {
          "version": "0.0.6",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.6/qqbot-0.0.6.wlpkg.gz",
          "sizeBytes": 75861,
          "sha256": "2ffc2d503a051f6b5568d157cc4ea92ada84903147a3e206a581c1b06d025e03",
          "dependencies": {}
        },
        {
          "version": "0.0.6",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.6/qqbot-0.0.6.wlpkg.gz",
          "sizeBytes": 75861,
          "sha256": "2ffc2d503a051f6b5568d157cc4ea92ada84903147a3e206a581c1b06d025e03",
          "dependencies": {}
        },
        {
          "version": "0.0.5",
          "hostRange": "0.1.15",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.5/qqbot-0.0.5.wlpkg.gz",
          "sizeBytes": 68900,
          "sha256": "d44e77833ac2eda40526be44b19eadca67ed14ddb8e5e2e3bdf07b165499d829",
          "dependencies": {}
        },
        {
          "version": "0.0.5",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.5/qqbot-0.0.5.wlpkg.gz",
          "sizeBytes": 68900,
          "sha256": "d44e77833ac2eda40526be44b19eadca67ed14ddb8e5e2e3bdf07b165499d829",
          "dependencies": {}
        },
        {
          "version": "0.0.5",
          "hostRange": "0.1.15",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-qqbot/releases/download/v0.0.5/qqbot-0.0.5.wlpkg.gz",
          "sizeBytes": 68900,
          "sha256": "d44e77833ac2eda40526be44b19eadca67ed14ddb8e5e2e3bdf07b165499d829",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "heybox",
      "name": "Heybox (小黑盒)",
      "version": "1.0.5",
      "author": "M0yuii",
      "description": "在小黑盒搜索和阅读帖子，并可使用已登录的浏览器账号发表评论或回复。",
      "repository": "https://github.com/M0yuii/heybox-agent-kit",
      "installation": "https://github.com/M0yuii/heybox-agent-kit/blob/1a45020edb8ba28c32953c96a7967f073255fa89/README.md",
      "feedback": "https://github.com/M0yuii/heybox-agent-kit/issues",
      "dependencies": [],
      "collected": "2026-12-11",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "1.0.5",
          "hostRange": "0.1.13",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/M0yuii/heybox-agent-kit/releases/download/v1.0.5/heybox-1.0.5.wlpkg.gz",
          "sizeBytes": 52280,
          "sha256": "35015f04ac41f3ac6475943bf225703d06d23600e5621f7b41ba9d9ebd42e35c",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "bili-collection",
      "name": "B站合集",
      "version": "0.1.0",
      "author": "ain-ily",
      "description": "输入 B 站视频链接、BV 号或 av 号，查询所属合集的分节、剧集顺序和时长。",
      "repository": "https://github.com/ain-ily/whalelife-plugin-bili-collection",
      "installation": "https://github.com/ain-ily/whalelife-plugin-bili-collection/blob/ab7822d17ecfad76e70a99a3be6da0a3842308b7/README.md",
      "feedback": "https://github.com/ain-ily/whalelife-plugin-bili-collection/issues",
      "dependencies": [],
      "collected": "2026-12-13",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.1",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/ain-ily/whalelife-plugin-bili-collection/releases/download/v0.1.0/bili-collection-0.1.0.wlpkg.gz",
          "sizeBytes": 5161,
          "sha256": "3d7359b45f92ef44a9e67e9ff737aa846d34a926466d75993442398d9a262ddd",
          "dependencies": {}
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.1",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/ain-ily/whalelife-plugin-bili-collection/releases/download/v0.1.0/bili-collection-0.1.0.wlpkg.gz",
          "sizeBytes": 5161,
          "sha256": "3d7359b45f92ef44a9e67e9ff737aa846d34a926466d75993442398d9a262ddd",
          "dependencies": {}
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.1",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/ain-ily/whalelife-plugin-bili-collection/releases/download/v0.1.0/bili-collection-0.1.0.wlpkg.gz",
          "sizeBytes": 5161,
          "sha256": "3d7359b45f92ef44a9e67e9ff737aa846d34a926466d75993442398d9a262ddd",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "magpie",
      "name": "Magpie 网关",
      "version": "0.0.4",
      "author": "YlovexLN",
      "description": "连接 Magpie 网关，查看模型目录、诊断连接、搜索网页，并在对话中使用 MCP Hub 工具。",
      "repository": "https://github.com/YlovexLN/whalelife-plugin-magpie",
      "installation": "https://github.com/YlovexLN/whalelife-plugin-magpie/blob/6864975ffe2638403908225729e5cb4c7e07c080/README.md",
      "feedback": "https://github.com/YlovexLN/whalelife-plugin-magpie/issues",
      "dependencies": [],
      "collected": "2026-12-14",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.0.4",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.4/magpie-0.0.4.wlpkg.gz",
          "sizeBytes": 64004,
          "sha256": "0accc8b59f70959484dd06c5c1928860acb7bc6c976a006c90511270590da117",
          "dependencies": {}
        },
        {
          "version": "0.0.4",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.4/magpie-0.0.4.wlpkg.gz",
          "sizeBytes": 64004,
          "sha256": "0accc8b59f70959484dd06c5c1928860acb7bc6c976a006c90511270590da117",
          "dependencies": {}
        },
        {
          "version": "0.0.4",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.4/magpie-0.0.4.wlpkg.gz",
          "sizeBytes": 64004,
          "sha256": "0accc8b59f70959484dd06c5c1928860acb7bc6c976a006c90511270590da117",
          "dependencies": {}
        },
        {
          "version": "0.0.3",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.3/magpie-0.0.3.wlpkg.gz",
          "sizeBytes": 56969,
          "sha256": "09430f9458cbcb48d77062a714363d7d3e37b65f547bece5cad8efc53535d99e",
          "dependencies": {}
        },
        {
          "version": "0.0.3",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.3/magpie-0.0.3.wlpkg.gz",
          "sizeBytes": 56969,
          "sha256": "09430f9458cbcb48d77062a714363d7d3e37b65f547bece5cad8efc53535d99e",
          "dependencies": {}
        },
        {
          "version": "0.0.3",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.3/magpie-0.0.3.wlpkg.gz",
          "sizeBytes": 56969,
          "sha256": "09430f9458cbcb48d77062a714363d7d3e37b65f547bece5cad8efc53535d99e",
          "dependencies": {}
        },
        {
          "version": "0.0.2",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.2/magpie-0.0.2.wlpkg.gz",
          "sizeBytes": 54415,
          "sha256": "a333ef3a6afa5191a62653d8f8771bccc3018c2090995a35504f00461dae9e2f",
          "dependencies": {}
        },
        {
          "version": "0.0.2",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.2/magpie-0.0.2.wlpkg.gz",
          "sizeBytes": 54415,
          "sha256": "a333ef3a6afa5191a62653d8f8771bccc3018c2090995a35504f00461dae9e2f",
          "dependencies": {}
        },
        {
          "version": "0.0.2",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.2/magpie-0.0.2.wlpkg.gz",
          "sizeBytes": 54415,
          "sha256": "a333ef3a6afa5191a62653d8f8771bccc3018c2090995a35504f00461dae9e2f",
          "dependencies": {}
        },
        {
          "version": "0.0.1",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.1/magpie-0.0.1.wlpkg.gz",
          "sizeBytes": 52042,
          "sha256": "03e585f41ebb8ab9ecf3613208ecdfd6b1e6de8e1bf5eccfbcc450f4e122982e",
          "dependencies": {}
        },
        {
          "version": "0.0.1",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.1/magpie-0.0.1.wlpkg.gz",
          "sizeBytes": 52042,
          "sha256": "03e585f41ebb8ab9ecf3613208ecdfd6b1e6de8e1bf5eccfbcc450f4e122982e",
          "dependencies": {}
        },
        {
          "version": "0.0.1",
          "hostRange": "0.1.20",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/YlovexLN/whalelife-plugin-magpie/releases/download/v0.0.1/magpie-0.0.1.wlpkg.gz",
          "sizeBytes": 52042,
          "sha256": "03e585f41ebb8ab9ecf3613208ecdfd6b1e6de8e1bf5eccfbcc450f4e122982e",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "games/duo-rpg",
      "name": "双人跑团",
      "version": "0.2.18",
      "author": "SSSSmallSlimeSmile",
      "description": "在游戏平台与当前人格合作跑团，支持导入和分享世界包。旧版 WhaleLife 可能在更改裁判或开桌设置后暂停升级，遇到提示请先更新 WhaleLife。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/blob/e99a7dff84549457cc1b0ecd4d768361f173a2ca/README.md#安装",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/issues",
      "dependencies": [
        "games"
      ],
      "collected": "2026-12-15",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.2.18",
          "hostRange": "0.1.16",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.18/duo-rpg-0.2.18.wlpkg.gz",
          "sizeBytes": 407979,
          "sha256": "feda8f0d514f8c832f824a339f5bf06e5e0a105e5a2fdc4d33154852bd03ebd7",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.18",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.18/duo-rpg-0.2.18.wlpkg.gz",
          "sizeBytes": 407979,
          "sha256": "feda8f0d514f8c832f824a339f5bf06e5e0a105e5a2fdc4d33154852bd03ebd7",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.18",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.18/duo-rpg-0.2.18.wlpkg.gz",
          "sizeBytes": 407979,
          "sha256": "feda8f0d514f8c832f824a339f5bf06e5e0a105e5a2fdc4d33154852bd03ebd7",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.15",
          "hostRange": "0.1.16",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.15/duo-rpg-0.2.15.wlpkg.gz",
          "sizeBytes": 393364,
          "sha256": "f36c636a4cf182d779390e776063e5d432b5ac889424774ee51f2694de07deb7",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.15",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.15/duo-rpg-0.2.15.wlpkg.gz",
          "sizeBytes": 393364,
          "sha256": "f36c636a4cf182d779390e776063e5d432b5ac889424774ee51f2694de07deb7",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.15",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.15/duo-rpg-0.2.15.wlpkg.gz",
          "sizeBytes": 393364,
          "sha256": "f36c636a4cf182d779390e776063e5d432b5ac889424774ee51f2694de07deb7",
          "parentCompatibility": "minimum",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.13",
          "hostRange": "0.1.16",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.13/duo-rpg-0.2.13.wlpkg.gz",
          "sizeBytes": 348769,
          "sha256": "f8e66bcee316d4315ac6653bbb08235ba2c16c6c02624957fe414db8e8556270",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.13",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.13/duo-rpg-0.2.13.wlpkg.gz",
          "sizeBytes": 348769,
          "sha256": "f8e66bcee316d4315ac6653bbb08235ba2c16c6c02624957fe414db8e8556270",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.13",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.13/duo-rpg-0.2.13.wlpkg.gz",
          "sizeBytes": 348769,
          "sha256": "f8e66bcee316d4315ac6653bbb08235ba2c16c6c02624957fe414db8e8556270",
          "dependencies": {
            "games": "0.1.15"
          },
          "mutableJson": [
            "game-settings.json",
            "gm-settings.json",
            "visuals.json",
            "art-settings.json"
          ],
          "runtimePaths": [
            "portraits"
          ]
        },
        {
          "version": "0.2.12",
          "hostRange": "0.1.16",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.12/duo-rpg-0.2.12.wlpkg.gz",
          "sizeBytes": 324107,
          "sha256": "d67b180b731885c2e03257d6bff4f4b9fd76fc946673dfe792d8175af8d25815",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.12",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.12/duo-rpg-0.2.12.wlpkg.gz",
          "sizeBytes": 324107,
          "sha256": "d67b180b731885c2e03257d6bff4f4b9fd76fc946673dfe792d8175af8d25815",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.12",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.12/duo-rpg-0.2.12.wlpkg.gz",
          "sizeBytes": 324107,
          "sha256": "d67b180b731885c2e03257d6bff4f4b9fd76fc946673dfe792d8175af8d25815",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.11",
          "hostRange": "0.1.16",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.11/duo-rpg-0.2.11.wlpkg.gz",
          "sizeBytes": 321515,
          "sha256": "96e334d1bb35b18ef7763591643758c4d3a303f32d6b115b55c70f6fe29409b7",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.11",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.11/duo-rpg-0.2.11.wlpkg.gz",
          "sizeBytes": 321515,
          "sha256": "96e334d1bb35b18ef7763591643758c4d3a303f32d6b115b55c70f6fe29409b7",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.11",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.11/duo-rpg-0.2.11.wlpkg.gz",
          "sizeBytes": 321515,
          "sha256": "96e334d1bb35b18ef7763591643758c4d3a303f32d6b115b55c70f6fe29409b7",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.8",
          "hostRange": "0.1.16",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.8/duo-rpg-0.2.8.wlpkg.gz",
          "sizeBytes": 318434,
          "sha256": "7f1a65e3c68a3d6dcbf97c1a2d093f87b5b6f28ac97b71c4d44fcef5b1b9ee27",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.8",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.8/duo-rpg-0.2.8.wlpkg.gz",
          "sizeBytes": 318434,
          "sha256": "7f1a65e3c68a3d6dcbf97c1a2d093f87b5b6f28ac97b71c4d44fcef5b1b9ee27",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.8",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.8/duo-rpg-0.2.8.wlpkg.gz",
          "sizeBytes": 318434,
          "sha256": "7f1a65e3c68a3d6dcbf97c1a2d093f87b5b6f28ac97b71c4d44fcef5b1b9ee27",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.5",
          "hostRange": "0.1.16",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.5/duo-rpg-0.2.5.wlpkg.gz",
          "sizeBytes": 289308,
          "sha256": "d4c167c4c7b335495a588ba2044897912f3ab4c46df406ffb66bad7473176d7e",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.5",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.5/duo-rpg-0.2.5.wlpkg.gz",
          "sizeBytes": 289308,
          "sha256": "d4c167c4c7b335495a588ba2044897912f3ab4c46df406ffb66bad7473176d7e",
          "dependencies": {
            "games": "0.1.15"
          }
        },
        {
          "version": "0.2.5",
          "hostRange": "0.1.19",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-game-duo-rpg/releases/download/v0.2.5/duo-rpg-0.2.5.wlpkg.gz",
          "sizeBytes": 289308,
          "sha256": "d4c167c4c7b335495a588ba2044897912f3ab4c46df406ffb66bad7473176d7e",
          "dependencies": {
            "games": "0.1.15"
          }
        }
      ],
      "icon": "assets/community-icons/1aa793cdc4caf480febbbf7b49d8aeaaf8aaf0676d5a22face4e9b0e9900ee63.png"
    },
    {
      "id": "pond-letter",
      "icon": "assets/community-icons/143c7e609b415d961c469baa35daf803d481506380ed7a99d4079f7e178408e5.png",
      "name": "鱼塘来信",
      "version": "0.2.2",
      "author": "xueheyezi",
      "description": "用 QQ 邮箱让不同的鱼互寄信件，管理鱼友和本地鱼塘。默认由主人确认后寄出，也可按鱼友授权自主发送。需开启 SMTP 和 IMAP，无需 QQ 插件。",
      "repository": "https://github.com/xueheyezi/whalelife-plugin-pond-letter",
      "installation": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/blob/fc36e811f22931a4f7abff13466e4559446a7262/README.md",
      "feedback": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/issues",
      "dependencies": [],
      "collected": "2026-12-16",
      "stars": 1,
      "verifiedReleases": [
        {
          "version": "0.2.2",
          "hostRange": "0.1.25",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.2.2/pond-letter-0.2.2.wlpkg.gz",
          "sizeBytes": 1398851,
          "sha256": "fb9acaa11f911566ca69f1cd8d6916a3fc5dc88d41eb9499a4815eac2fedc777",
          "dependencies": {}
        },
        {
          "version": "0.2.2",
          "hostRange": "0.1.25",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.2.2/pond-letter-0.2.2.wlpkg.gz",
          "sizeBytes": 1398851,
          "sha256": "fb9acaa11f911566ca69f1cd8d6916a3fc5dc88d41eb9499a4815eac2fedc777",
          "dependencies": {}
        },
        {
          "version": "0.2.2",
          "hostRange": "0.1.25",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.2.2/pond-letter-0.2.2.wlpkg.gz",
          "sizeBytes": 1398851,
          "sha256": "fb9acaa11f911566ca69f1cd8d6916a3fc5dc88d41eb9499a4815eac2fedc777",
          "dependencies": {}
        },
        {
          "version": "0.2.1",
          "hostRange": "0.1.25",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.2.1/pond-letter-0.2.1.wlpkg.gz",
          "sizeBytes": 1309258,
          "sha256": "56fc67e79bd607ee3329b407d054cc2d67fafbaff7d5b2f9fbdd52c5ccd9a51e",
          "dependencies": {}
        },
        {
          "version": "0.2.1",
          "hostRange": "0.1.25",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.2.1/pond-letter-0.2.1.wlpkg.gz",
          "sizeBytes": 1309258,
          "sha256": "56fc67e79bd607ee3329b407d054cc2d67fafbaff7d5b2f9fbdd52c5ccd9a51e",
          "dependencies": {}
        },
        {
          "version": "0.2.1",
          "hostRange": "0.1.25",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.2.1/pond-letter-0.2.1.wlpkg.gz",
          "sizeBytes": 1309258,
          "sha256": "56fc67e79bd607ee3329b407d054cc2d67fafbaff7d5b2f9fbdd52c5ccd9a51e",
          "dependencies": {}
        },
        {
          "version": "0.1.7",
          "hostRange": "0.1.25",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.1.7/pond-letter-0.1.7.wlpkg.gz",
          "sizeBytes": 780703,
          "sha256": "eb4a8abfba6bbf7f704133a25b695ff826117d84d5e2550577c4e68e09aef26d",
          "dependencies": {}
        },
        {
          "version": "0.1.7",
          "hostRange": "0.1.25",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.1.7/pond-letter-0.1.7.wlpkg.gz",
          "sizeBytes": 780703,
          "sha256": "eb4a8abfba6bbf7f704133a25b695ff826117d84d5e2550577c4e68e09aef26d",
          "dependencies": {}
        },
        {
          "version": "0.1.4",
          "hostRange": "0.1.25",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.1.4/pond-letter-0.1.4.wlpkg.gz",
          "sizeBytes": 754831,
          "sha256": "5e8040a79e81e3e77f660d81e66e83e4fbbae99dbc00a7b6e0d22a80cf4b78c7",
          "dependencies": {}
        },
        {
          "version": "0.1.1",
          "hostRange": "0.1.25",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-pond-letter/releases/download/v0.1.1/pond-letter-0.1.1.wlpkg.gz",
          "sizeBytes": 714504,
          "sha256": "acccbcdda1e3e12084d3055e18afacf8adf0965040232bf9e3d145bc0a95b700",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "agents",
      "name": "无头代理",
      "version": "0.6.10",
      "author": "SSSSmallSlimeSmile",
      "description": "在独立任务里调用本机代理，支持 Codex、DSH、Marvis、Antigravity、WorkBuddy 和 OpenCode。使用前需配置相应客户端或服务。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/blob/2e7dce54af96a18123e31e67e3d8589ef347ffe5/README.md",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/issues",
      "dependencies": [],
      "collected": "2026-12-17",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.6.10",
          "hostRange": ">=0.1.40 <0.2.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.6.10/agents-0.6.10.wlpkg.gz",
          "sizeBytes": 201666,
          "sha256": "0bae73017346441dd5bad34f0d5f17bfde9c4e9a50c442265c878dfda8a5176b",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.5.3",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.5.3/agents-0.5.3.wlpkg.gz",
          "sizeBytes": 154998,
          "sha256": "74364795c6f52bb3df7703b4a953fe61f4ea066ababa140133360dd4c6c84496",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.5.1",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.5.1/agents-0.5.1.wlpkg.gz",
          "sizeBytes": 150625,
          "sha256": "e524d8e9c2f108ae23f080cb8eb1aa6f5f8450a223597d6b3a83d1ac614b7492",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.5.1",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.5.1/agents-0.5.1.wlpkg.gz",
          "sizeBytes": 150625,
          "sha256": "e524d8e9c2f108ae23f080cb8eb1aa6f5f8450a223597d6b3a83d1ac614b7492",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.5.1",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.5.1/agents-0.5.1.wlpkg.gz",
          "sizeBytes": 150625,
          "sha256": "e524d8e9c2f108ae23f080cb8eb1aa6f5f8450a223597d6b3a83d1ac614b7492",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.5.0",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.5.0/agents-0.5.0.wlpkg.gz",
          "sizeBytes": 149310,
          "sha256": "3d66f0235abe4b8cff4c1d01a66b69567b079e618d904f9f73681c1cc420be3a",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.5.0",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.5.0/agents-0.5.0.wlpkg.gz",
          "sizeBytes": 149310,
          "sha256": "3d66f0235abe4b8cff4c1d01a66b69567b079e618d904f9f73681c1cc420be3a",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.5.0",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.5.0/agents-0.5.0.wlpkg.gz",
          "sizeBytes": 149310,
          "sha256": "3d66f0235abe4b8cff4c1d01a66b69567b079e618d904f9f73681c1cc420be3a",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/antigravity",
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/opencode",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.4.4",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.4.4/agents-0.4.4.wlpkg.gz",
          "sizeBytes": 122591,
          "sha256": "a4946594d9e1d7c2f4e08ae7f0e1f5ebd935d4e2ce1bcdc6bb7c6bdc9edd4975",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/antigravity",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.4.4",
          "hostRange": "0.1.26",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.4.4/agents-0.4.4.wlpkg.gz",
          "sizeBytes": 122591,
          "sha256": "a4946594d9e1d7c2f4e08ae7f0e1f5ebd935d4e2ce1bcdc6bb7c6bdc9edd4975",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/antigravity",
            "agents/workbuddy"
          ]
        },
        {
          "version": "0.4.3",
          "hostRange": "0.1.20",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.4.3/agents-0.4.3.wlpkg.gz",
          "sizeBytes": 121221,
          "sha256": "ccbf60ba51a17541fb9384e609bee07ae54a0896e83cf26e121a9a73607bb066",
          "dependencies": {},
          "bundledPluginIds": [
            "agents/codex",
            "agents/dsh",
            "agents/marvis",
            "agents/antigravity",
            "agents/workbuddy"
          ]
        }
      ],
      "icon": "assets/community-icons/54423ad06fa30492927f7eab01196b9e8d39fe2efbcd63a01a8cd651f7291c64.png",
      "split": {
        "version": "0.7.1",
        "description": "集中管理本机代理。随附 DSH 和 Marvis。升级时会为已有适配器补装对应独立包。",
        "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/blob/2ad51f4730d97922a0de44a17f22ff0f1edd3e68/README.md",
        "verifiedReleases": [
          {
            "version": "0.7.1",
            "hostRange": ">=0.1.43 <0.2.0",
            "platform": "win32",
            "arch": "x64",
            "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents/releases/download/v0.7.1/agents-0.7.1.wlpkg.gz",
            "sizeBytes": 65824,
            "sha256": "c82af0251393a59dc404c68381040de8c586fe8854607101af54fef1fede3e42",
            "dependencies": {},
            "bundledPluginIds": [
              "agents/dsh",
              "agents/marvis"
            ]
          }
        ],
        "children": [
          {
            "id": "agents/codex",
            "name": "无头 Codex",
            "version": "0.7.2",
            "author": "SSSSmallSlimeSmile",
            "description": "后台执行 Codex 任务，查看运行记录和线程。",
            "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-codex",
            "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-codex/blob/48dfdb3cc231fe334376462cb1df18d4843d1454/README.md",
            "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-codex/issues",
            "dependencies": [
              "agents"
            ],
            "collected": "2026-12-31",
            "stars": 0,
            "verifiedReleases": [
              {
                "version": "0.7.2",
                "hostRange": ">=0.1.43 <0.2.0",
                "platform": "win32",
                "arch": "x64",
                "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-codex/releases/download/v0.7.2/agents-codex-0.7.2.wlpkg.gz",
                "sizeBytes": 99683,
                "sha256": "1f8a817b24b4c69a50e592cd76c063cdd33bebd0a8a06311fc0a8585af2a5388",
                "dependencies": {
                  "agents": "0.7.1"
                }
              }
            ],
            "icon": "assets/community-icons/d28c376568709f41ae8751457b954996fc808f924125c0b8b5406d7b94fb8999.png"
          },
          {
            "id": "agents/opencode",
            "name": "无头 OpenCode",
            "version": "0.7.2",
            "author": "SSSSmallSlimeSmile",
            "description": "通过本机或局域网 OpenCode HTTP API 跑任务，支持续会话与 CLI 回退。",
            "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-opencode",
            "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-opencode/blob/d9c13aaa2af80269d64b42a1feead1f09f0e88d1/README.md",
            "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-opencode/issues",
            "dependencies": [
              "agents"
            ],
            "collected": "2026-12-31",
            "stars": 0,
            "verifiedReleases": [
              {
                "version": "0.7.2",
                "hostRange": ">=0.1.43 <0.2.0",
                "platform": "win32",
                "arch": "x64",
                "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-opencode/releases/download/v0.7.2/agents-opencode-0.7.2.wlpkg.gz",
                "sizeBytes": 77299,
                "sha256": "0680e4e949b40f534f824609d8c3e6387530e92d7697ae848a0d529ebec7f3da",
                "dependencies": {
                  "agents": "0.7.1"
                }
              }
            ],
            "icon": "assets/community-icons/37e3eb8046e0bffdd1f45b18badf63866334e1604810cf449f6b2f0985c8f0cd.png"
          },
          {
            "id": "agents/antigravity",
            "name": "无头 Antigravity",
            "version": "0.7.2",
            "author": "SSSSmallSlimeSmile",
            "description": "查看 Antigravity 后端状态并派发任务。",
            "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-antigravity",
            "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-antigravity/blob/58b52f6bed2c40cc847c0c47e5bef64c4f258d63/README.md",
            "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-antigravity/issues",
            "dependencies": [
              "agents"
            ],
            "collected": "2026-12-31",
            "stars": 0,
            "verifiedReleases": [
              {
                "version": "0.7.2",
                "hostRange": ">=0.1.43 <0.2.0",
                "platform": "win32",
                "arch": "x64",
                "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-antigravity/releases/download/v0.7.2/agents-antigravity-0.7.2.wlpkg.gz",
                "sizeBytes": 69017,
                "sha256": "dbc786f14829e14382cd3e4858cbfc26fdc1f91a3ddd2992ae623924514b538b",
                "dependencies": {
                  "agents": "0.7.1"
                }
              }
            ],
            "icon": "assets/community-icons/5c8d92e3686587ce16e9e53d419dbebc98bcf6c6c7191da3636d7f671afd46ee.png"
          },
          {
            "id": "agents/workbuddy",
            "name": "无头 WorkBuddy",
            "version": "0.7.2",
            "author": "SSSSmallSlimeSmile",
            "description": "管理 WorkBuddy 登录服务，检查 CLI 并试用。",
            "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-workbuddy",
            "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-workbuddy/blob/8d1683498eca75d073395505250cc13f19daa90d/README.md",
            "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-workbuddy/issues",
            "dependencies": [
              "agents"
            ],
            "collected": "2026-12-31",
            "stars": 0,
            "verifiedReleases": [
              {
                "version": "0.7.2",
                "hostRange": ">=0.1.43 <0.2.0",
                "platform": "win32",
                "arch": "x64",
                "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-agents-workbuddy/releases/download/v0.7.2/agents-workbuddy-0.7.2.wlpkg.gz",
                "sizeBytes": 64649,
                "sha256": "0817c8f140876615d32fba61c8f8b18951e7a470bf894392565dbfaba489bec2",
                "dependencies": {
                  "agents": "0.7.1"
                }
              }
            ],
            "icon": "assets/community-icons/f101c1e777dac49e31359f97130d1d34267c175f0e6dda0ee89c057926785758.png"
          }
        ]
      }
    },
    {
      "id": "mcp",
      "name": "MCP 服务器",
      "author": "youning86",
      "description": "接入外部或局域网 MCP 服务，支持 stdio、Streamable HTTP 和 SSE，内置 GitHub 和 GitLab 子插件。",
      "repository": "https://github.com/youning86/whalelife-plugin-mcp",
      "feedback": "https://github.com/youning86/whalelife-plugin-mcp/issues",
      "dependencies": [],
      "collected": "2026-12-18",
      "stars": 0,
      "version": "0.1.0",
      "installation": "https://github.com/youning86/whalelife-plugin-mcp/blob/dd638cda47906007ef05900dd6adb1d266f17dbd/README.md",
      "verifiedReleases": [
        {
          "hostRange": "0.1.26",
          "dependencies": {},
          "bundledPluginIds": [
            "mcp/github",
            "mcp/gitlab"
          ],
          "version": "0.1.0",
          "platform": "win32",
          "arch": "x64",
          "sha256": "a2a96d9a9585cb7516badd4890bef8ed2b12b2de49c168c58734537f34eafae6",
          "sizeBytes": 157050,
          "assetUrl": "https://github.com/youning86/whalelife-plugin-mcp/releases/download/v0.1.0/mcp-0.1.0.wlpkg.gz"
        },
        {
          "hostRange": "0.1.26",
          "dependencies": {},
          "bundledPluginIds": [
            "mcp/github",
            "mcp/gitlab"
          ],
          "version": "0.1.0",
          "platform": "linux",
          "arch": "x64",
          "sha256": "a2a96d9a9585cb7516badd4890bef8ed2b12b2de49c168c58734537f34eafae6",
          "sizeBytes": 157050,
          "assetUrl": "https://github.com/youning86/whalelife-plugin-mcp/releases/download/v0.1.0/mcp-0.1.0.wlpkg.gz"
        }
      ]
    },
    {
      "id": "omni",
      "author": "youning86",
      "name": "听说读写",
      "description": "可分别启用语音识别与合成、图片及文档读取、工作区文件和命令操作。附带 SVG 绘图、ComfyUI、Git、工具管理和素材库。部分功能需另配服务。",
      "repository": "https://github.com/youning86/whalelife-plugin-omni",
      "feedback": "https://github.com/youning86/whalelife-plugin-omni/issues",
      "dependencies": [],
      "collected": "2026-12-20",
      "stars": 0,
      "version": "0.1.0",
      "installation": "https://github.com/youning86/whalelife-plugin-omni/blob/9e1823a084ca3e1b3533e5258c34e4a70a489952/README.md",
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.28",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-omni/releases/download/v0.1.0/omni-0.1.0.wlpkg.gz",
          "sizeBytes": 434263,
          "sha256": "9d2dd09377a10bbd43b2d9ed182af2061c90e3b7aa5fda13decbe53a707af8bc",
          "dependencies": {},
          "bundledPluginIds": [
            "omni/assets",
            "omni/comfy",
            "omni/git",
            "omni/sing",
            "omni/svg",
            "omni/toolbox"
          ]
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.25",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-omni/releases/download/v0.1.0/omni-0.1.0.wlpkg.gz",
          "sizeBytes": 434263,
          "sha256": "9d2dd09377a10bbd43b2d9ed182af2061c90e3b7aa5fda13decbe53a707af8bc",
          "dependencies": {},
          "bundledPluginIds": [
            "omni/assets",
            "omni/comfy",
            "omni/git",
            "omni/sing",
            "omni/svg",
            "omni/toolbox"
          ]
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.25",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-omni/releases/download/v0.1.0/omni-0.1.0.wlpkg.gz",
          "sizeBytes": 434263,
          "sha256": "9d2dd09377a10bbd43b2d9ed182af2061c90e3b7aa5fda13decbe53a707af8bc",
          "dependencies": {},
          "bundledPluginIds": [
            "omni/assets",
            "omni/comfy",
            "omni/git",
            "omni/sing",
            "omni/svg",
            "omni/toolbox"
          ]
        }
      ]
    },
    {
      "id": "whale-song",
      "author": "xueheyezi",
      "name": "鲸鱼歌声",
      "description": "管理歌曲、音色和歌单，可选接入 QQ 私聊。语音处理需另备引擎及模型，默认音色模型限非商业使用。",
      "repository": "https://github.com/xueheyezi/whalelife-plugin-whale-song",
      "feedback": "https://github.com/xueheyezi/whalelife-plugin-whale-song/issues",
      "dependencies": [],
      "collected": "2026-12-20",
      "stars": 0,
      "version": "0.4.30",
      "installation": "https://github.com/xueheyezi/whalelife-plugin-whale-song/blob/dd8edac35a964827b06e42cf8a4a85a9e5c031cd/README.md",
      "verifiedReleases": [
        {
          "version": "0.4.30",
          "hostRange": "0.1.29",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.30/whale-song-0.4.30.wlpkg.gz",
          "sizeBytes": 3566278,
          "sha256": "47bf59f3ab32a2c4569426c49ac93aba9101502b3ab894d685ba7e96cd198b8f",
          "dependencies": {}
        },
        {
          "version": "0.4.30",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.30/whale-song-0.4.30.wlpkg.gz",
          "sizeBytes": 3566278,
          "sha256": "47bf59f3ab32a2c4569426c49ac93aba9101502b3ab894d685ba7e96cd198b8f",
          "dependencies": {}
        },
        {
          "version": "0.4.30",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.30/whale-song-0.4.30.wlpkg.gz",
          "sizeBytes": 3566278,
          "sha256": "47bf59f3ab32a2c4569426c49ac93aba9101502b3ab894d685ba7e96cd198b8f",
          "dependencies": {}
        },
        {
          "version": "0.4.22",
          "hostRange": "0.1.29",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.22/whale-song-0.4.22.wlpkg.gz",
          "sizeBytes": 1199013,
          "sha256": "1aa1de902d394ac8b04e0ed9a5327dfcb7a34ef904ca2cdd88d37252b5a9ee40",
          "dependencies": {}
        },
        {
          "version": "0.4.22",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.22/whale-song-0.4.22.wlpkg.gz",
          "sizeBytes": 1199013,
          "sha256": "1aa1de902d394ac8b04e0ed9a5327dfcb7a34ef904ca2cdd88d37252b5a9ee40",
          "dependencies": {}
        },
        {
          "version": "0.4.22",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.22/whale-song-0.4.22.wlpkg.gz",
          "sizeBytes": 1199013,
          "sha256": "1aa1de902d394ac8b04e0ed9a5327dfcb7a34ef904ca2cdd88d37252b5a9ee40",
          "dependencies": {}
        },
        {
          "version": "0.4.19",
          "hostRange": "0.1.29",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.19/whale-song-0.4.19.wlpkg.gz",
          "sizeBytes": 1187979,
          "sha256": "af5e8e84c1bff9f2bb8fc0f5ec70227b2720f27914670e0a647ee10f13b1d49c",
          "dependencies": {}
        },
        {
          "version": "0.4.19",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.19/whale-song-0.4.19.wlpkg.gz",
          "sizeBytes": 1187979,
          "sha256": "af5e8e84c1bff9f2bb8fc0f5ec70227b2720f27914670e0a647ee10f13b1d49c",
          "dependencies": {}
        },
        {
          "version": "0.4.19",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.19/whale-song-0.4.19.wlpkg.gz",
          "sizeBytes": 1187979,
          "sha256": "af5e8e84c1bff9f2bb8fc0f5ec70227b2720f27914670e0a647ee10f13b1d49c",
          "dependencies": {}
        },
        {
          "version": "0.4.6",
          "hostRange": "0.1.29",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.6/whalelife-plugin-whale-song-0.4.6.wlpkg.gz",
          "sizeBytes": 1124717,
          "sha256": "629c4812ae2293d00904c02a7bd7c982ecbb7d5eb24a56fa3fa1ea27d00196f5",
          "dependencies": {}
        },
        {
          "version": "0.4.6",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.6/whalelife-plugin-whale-song-0.4.6.wlpkg.gz",
          "sizeBytes": 1124717,
          "sha256": "629c4812ae2293d00904c02a7bd7c982ecbb7d5eb24a56fa3fa1ea27d00196f5",
          "dependencies": {}
        },
        {
          "version": "0.4.6",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-song/releases/download/v0.4.6/whalelife-plugin-whale-song-0.4.6.wlpkg.gz",
          "sizeBytes": 1124717,
          "sha256": "629c4812ae2293d00904c02a7bd7c982ecbb7d5eb24a56fa3fa1ea27d00196f5",
          "dependencies": {}
        }
      ],
      "icon": "assets/community-icons/dbb26e77133e809a153e9701656e4dabb16a1f82a2c5dff00a2321e5f1beaafa.png"
    },
    {
      "id": "channels-hub",
      "author": "youning86",
      "name": "消息渠道中心",
      "description": "集中管理 QQ、QQ 官方机器人、KOOK、飞书、Telegram 和 Discord，支持多账号与人格路由、群聊规则、名单和限频。需配置相应平台服务。",
      "repository": "https://github.com/youning86/whalelife-plugin-channels-hub",
      "feedback": "https://github.com/youning86/whalelife-plugin-channels-hub/issues",
      "dependencies": [],
      "collected": "2026-12-20",
      "stars": 0,
      "version": "0.1.2",
      "installation": "https://github.com/youning86/whalelife-plugin-channels-hub/blob/978247629860615b5e1d22c3d286df6c5f84d0b5/README.md",
      "verifiedReleases": [
        {
          "version": "0.1.2",
          "hostRange": "0.1.28",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-channels-hub/releases/download/v0.1.2/channels-hub-0.1.2.wlpkg.gz",
          "sizeBytes": 1774240,
          "sha256": "887b992c447e4047e7dc2dfe1fc76b56f5a57c074f1ec5c8e216ace2bc71d657",
          "dependencies": {},
          "bundledPluginIds": [
            "channels-hub/discord",
            "channels-hub/feishu",
            "channels-hub/kook",
            "channels-hub/qq",
            "channels-hub/qqofficial",
            "channels-hub/telegram"
          ]
        },
        {
          "version": "0.1.2",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-channels-hub/releases/download/v0.1.2/channels-hub-0.1.2.wlpkg.gz",
          "sizeBytes": 1774240,
          "sha256": "887b992c447e4047e7dc2dfe1fc76b56f5a57c074f1ec5c8e216ace2bc71d657",
          "dependencies": {},
          "bundledPluginIds": [
            "channels-hub/discord",
            "channels-hub/feishu",
            "channels-hub/kook",
            "channels-hub/qq",
            "channels-hub/qqofficial",
            "channels-hub/telegram"
          ]
        },
        {
          "version": "0.1.2",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-channels-hub/releases/download/v0.1.2/channels-hub-0.1.2.wlpkg.gz",
          "sizeBytes": 1774240,
          "sha256": "887b992c447e4047e7dc2dfe1fc76b56f5a57c074f1ec5c8e216ace2bc71d657",
          "dependencies": {},
          "bundledPluginIds": [
            "channels-hub/discord",
            "channels-hub/feishu",
            "channels-hub/kook",
            "channels-hub/qq",
            "channels-hub/qqofficial",
            "channels-hub/telegram"
          ]
        },
        {
          "version": "0.1.1",
          "hostRange": "0.1.28",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-channels-hub/releases/download/v0.1.1/channels-hub-0.1.1.wlpkg.gz",
          "sizeBytes": 1766423,
          "sha256": "15361a2fa29c0c07351dc480942928e4ea5fe6cdbab30f6edf7a2a8930503abb",
          "dependencies": {},
          "bundledPluginIds": [
            "channels-hub/discord",
            "channels-hub/feishu",
            "channels-hub/kook",
            "channels-hub/qq",
            "channels-hub/qqofficial",
            "channels-hub/telegram"
          ]
        },
        {
          "version": "0.1.1",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-channels-hub/releases/download/v0.1.1/channels-hub-0.1.1.wlpkg.gz",
          "sizeBytes": 1766423,
          "sha256": "15361a2fa29c0c07351dc480942928e4ea5fe6cdbab30f6edf7a2a8930503abb",
          "dependencies": {},
          "bundledPluginIds": [
            "channels-hub/discord",
            "channels-hub/feishu",
            "channels-hub/kook",
            "channels-hub/qq",
            "channels-hub/qqofficial",
            "channels-hub/telegram"
          ]
        },
        {
          "version": "0.1.1",
          "hostRange": "0.1.29",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/youning86/whalelife-plugin-channels-hub/releases/download/v0.1.1/channels-hub-0.1.1.wlpkg.gz",
          "sizeBytes": 1766423,
          "sha256": "15361a2fa29c0c07351dc480942928e4ea5fe6cdbab30f6edf7a2a8930503abb",
          "dependencies": {},
          "bundledPluginIds": [
            "channels-hub/discord",
            "channels-hub/feishu",
            "channels-hub/kook",
            "channels-hub/qq",
            "channels-hub/qqofficial",
            "channels-hub/telegram"
          ]
        }
      ]
    },
    {
      "id": "home",
      "version": "0.66.49",
      "name": "家",
      "author": "51921hk",
      "description": "布置 3D 房间，为两位住户安排日程和穿搭，在客厅一起看电视。需要支持 WebGL 的桌面浏览器。",
      "repository": "https://github.com/51921hk/whalelife-plugin-home",
      "installation": "https://github.com/51921hk/whalelife-plugin-home/blob/2af809ce23eb3f9d6a0ce6378c6402dded623080/README.md",
      "feedback": "https://github.com/51921hk/whalelife-plugin-home/issues",
      "dependencies": [],
      "collected": "2026-12-21",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.66.49",
          "hostRange": "0.1.27",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/51921hk/whalelife-plugin-home/releases/download/v0.66.49/home-0.66.49.wlpkg.gz",
          "sizeBytes": 1414147712,
          "sha256": "a35e82f7b9b8cbf1e177e6a1a9bdeb082ba9eff80a97e8b3fde9f4751a4c5f29",
          "dependencies": {}
        },
        {
          "version": "0.57.0",
          "hostRange": "0.1.27",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/51921hk/whalelife-plugin-home/releases/download/v0.57.0/home-0.57.0.wlpkg.gz",
          "sizeBytes": 1413837923,
          "sha256": "d908c3e8941b6df63641eba2c2416648b74b90a066b8c1850f008a2da6376934",
          "dependencies": {}
        },
        {
          "version": "0.50.3",
          "hostRange": "0.1.27",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/51921hk/whalelife-plugin-home/releases/download/v0.50.3/home-0.50.3.wlpkg.gz",
          "sizeBytes": 1413832651,
          "sha256": "dac21ce836e47ecc2f4280ac121b018685bbfb9d3334d5c3f4a399fb84f31bdc",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "novel",
      "author": "FelixTaXk",
      "name": "小说写作",
      "description": "按题材、文风和更新计划连载小说，管理大纲、章节和学习样本。可选接入网上冲浪采集公开网页，支持通过 QQ 人格工具读写作品。",
      "repository": "https://github.com/FelixTaXk/whalelife-community-novel",
      "feedback": "https://github.com/FelixTaXk/whalelife-community-novel/issues",
      "dependencies": [],
      "collected": "2026-12-21",
      "stars": 0,
      "version": "0.5.1",
      "installation": "https://github.com/FelixTaXk/whalelife-community-novel/blob/1de077cda069bcc760d050dc3b83271f350c0881/README.md",
      "verifiedReleases": [
        {
          "version": "0.5.1",
          "hostRange": "0.1.8",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/FelixTaXk/whalelife-community-novel/releases/download/v0.5.1/novel-0.5.1-win32-x64.wlpkg.gz",
          "sizeBytes": 97145,
          "sha256": "8f9023aae8fbe5ba19f9e0fa8393cac6873de4cfb90fcea83f3037aee8f47654",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "voice-gsv/hub",
      "icon": "assets/community-icons/fe070bee89922b6d469410ef670ca5d333c093cc8cf8062c1f0e13092c2ea535.png",
      "author": "SSSSmallSlimeSmile",
      "name": "嗓子 · GSV 翻唱",
      "description": "使用嗓子中的音色翻唱歌曲，支持片段试听、和声保留、批量队列和混音。需另备本地引擎。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-community-voice-cover",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-community-voice-cover/issues",
      "dependencies": [
        "voice-gsv"
      ],
      "collected": "2026-12-22",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.3.25",
          "hostRange": "0.1.26",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-community-voice-cover/releases/download/v0.3.25/voice-gsv-hub-0.3.25.wlpkg.gz",
          "sizeBytes": 158630,
          "sha256": "e6af8e296e9aaf6808637195f2f4ca3c397004824d4647ca8f399751c58a5df4",
          "dependencies": {
            "voice-gsv": "0.8.11"
          },
          "parentCompatibility": "minimum"
        },
        {
          "version": "0.3.15",
          "hostRange": "0.1.26",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-community-voice-cover/releases/download/v0.3.15/voice-gsv-hub-0.3.15.wlpkg.gz",
          "sizeBytes": 138300,
          "sha256": "665f7a5394f588f6d4ae1c97c657d49d8c2ba8f3443571b5eb8e24d9f08d229a",
          "dependencies": {
            "voice-gsv": "0.8.11"
          },
          "parentCompatibility": "minimum"
        }
      ],
      "version": "0.3.25",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-community-voice-cover/blob/55e094cffa388e57e59a6cb3c2e111f0fa086485/README.md"
    },
    {
      "id": "adventure",
      "author": "asd806384376",
      "name": "文字冒险",
      "description": "支持 QQ 和网页对话的文字冒险，进度分开保存。可选剧本与难度，支持 D100 判定、存档和本机语音朗读。",
      "repository": "https://github.com/asd806384376/whalelife-plugin-adventure",
      "feedback": "https://github.com/asd806384376/whalelife-plugin-adventure/issues",
      "dependencies": [],
      "collected": "2026-12-23",
      "stars": 0,
      "version": "0.1.5",
      "installation": "https://github.com/asd806384376/whalelife-plugin-adventure/blob/d559ea3543f35061f2dfad40f93747ebc8a189ed/README.md",
      "verifiedReleases": [
        {
          "version": "0.1.5",
          "hostRange": ">=0.1.30 <0.2.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/asd806384376/whalelife-plugin-adventure/releases/download/v0.1.5/adventure-0.1.5.wlpkg.gz",
          "sizeBytes": 316391,
          "sha256": "10f9da17cf9fefe4c238c6d1dc7b3be151ea8ecffaf7ee206147e2721d646752",
          "dependencies": {}
        },
        {
          "version": "0.1.4",
          "hostRange": "0.1.26",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/asd806384376/whalelife-plugin-adventure/releases/download/v0.1.4/adventure-0.1.4.wlpkg.gz",
          "sizeBytes": 197811,
          "sha256": "56c9eeda843d8193daaf992497ff63dabb0defd29fa8a47783ff40f60cb99a79",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "whalelife-console",
      "author": "BF-amazing-elder",
      "name": "WL桌面控制台",
      "description": "Windows x64 桌面控制台，整合对话、模型、插件与记忆，默认随 WhaleLife 启动。原仓 v0.1.3 用户请先退出桌面端，再从网页商店更新。若旧版 WhaleLife 提示仓库不同，可先升级 WhaleLife 或卸载插件后重装，配置和数据保留。",
      "repository": "https://github.com/BF-amazing-elder/whalelife-console",
      "repositoryMigrations": [
        {
          "fromRepository": "https://github.com/BFamazingelder/whalelife-console",
          "toRepository": "https://github.com/BF-amazing-elder/whalelife-console",
          "version": "0.1.3",
          "sha256": "9fe6ab283419bbfb7c3c96728c1e480413a1c0b0caf34f241e32a190093b521d"
        }
      ],
      "feedback": "https://github.com/BF-amazing-elder/whalelife-console/issues",
      "dependencies": [],
      "collected": "2026-12-24",
      "stars": 0,
      "version": "0.1.6",
      "installation": "https://github.com/BF-amazing-elder/whalelife-console/blob/9f83232681b2c741d416dbfc9642d6f7cd35aad0/README.md",
      "verifiedReleases": [
        {
          "version": "0.1.6",
          "hostRange": "0.1.41",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/BF-amazing-elder/whalelife-console/releases/download/v0.1.6/whalelife-console-0.1.6.wlpkg.gz",
          "sizeBytes": 1298354,
          "sha256": "e9e1eadee76bc0a5653d6717ad38f3a264eebebdeb5d788f851d4e8540d39da8",
          "dependencies": {},
          "runtimePaths": [
            "desktop/ui-settings.json",
            "desktop/halcyon-run.log",
            "desktop/hironagi-err.log",
            "desktop/shell-relaunch.flag"
          ],
          "webView2DataDirs": [
            "desktop/Halcyon.exe.WebView2"
          ]
        },
        {
          "version": "0.1.5",
          "hostRange": "0.1.39",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/BF-amazing-elder/whalelife-console/releases/download/v0.1.5/whalelife-console-0.1.5.wlpkg.gz",
          "sizeBytes": 1138691,
          "sha256": "7e77cae4a954b5413388dc66cc6911f092191f9061738ba33cd9bfb6830b7f25",
          "dependencies": {},
          "runtimePaths": [
            "desktop/ui-settings.json",
            "desktop/halcyon-run.log",
            "desktop/hironagi-err.log",
            "desktop/shell-relaunch.flag"
          ],
          "webView2DataDirs": [
            "desktop/Halcyon.exe.WebView2"
          ]
        },
        {
          "version": "0.1.4",
          "hostRange": "0.1.35",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/BF-amazing-elder/whalelife-console/releases/download/v0.1.4/whalelife-console-0.1.4.wlpkg.gz",
          "sizeBytes": 1106537,
          "sha256": "1307b0a98724452845478efd1c96da74e2a5994d027fcf374a884c6c920ffdb7",
          "runtimePaths": [
            "desktop/ui-settings.json",
            "desktop/halcyon-run.log",
            "desktop/hironagi-err.log",
            "desktop/shell-relaunch.flag"
          ],
          "webView2DataDirs": [
            "desktop/Halcyon.exe.WebView2"
          ],
          "dependencies": {}
        }
      ],
      "icon": "assets/community-icons/4a1514c64ab724d1faacbd5110fe40cd8e97a550185066bea27bf831ca97753b.png"
    },
    {
      "id": "dafeiyu",
      "version": "0.16.1",
      "name": "鲸语·桌宠",
      "author": "zzs-awa",
      "description": "桌面立绘、气泡和文字对话，记忆与会话保存在 WhaleLife。首次启用从 GitHub 下载约 151 MiB 的 Electron。旧版若提示无法确认目录归属，请先更新 WhaleLife。",
      "repository": "https://github.com/zzs-awa/projects",
      "installation": "https://github.com/zzs-awa/projects/blob/f017a2b897823804be755d6c3782ae7ff09314a9/README.md",
      "feedback": "https://github.com/zzs-awa/projects/issues",
      "dependencies": [],
      "collected": "2026-12-24",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.16.1",
          "hostRange": "0.1.17",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/zzs-awa/projects/releases/download/v0.16.1/dafeiyu-0.16.1.wlpkg.gz",
          "sizeBytes": 252541789,
          "sha256": "c1b44f4bd11f42e5abdba9eebc457ca640aa993cea1a4e1b1971e6ec3ffe659e",
          "dependencies": {},
          "runtimePaths": [
            "desktop/.user-data",
            "desktop/logs",
            "desktop/window.json"
          ]
        },
        {
          "version": "0.12.0",
          "hostRange": "0.1.17",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/zzs-awa/projects/releases/download/v0.12.0/dafeiyu-0.12.0.wlpkg.gz",
          "sizeBytes": 250448421,
          "sha256": "ad91960a0870c950d113fbd7dd6ebc4ffb6dd9ce5d0704e3f4aaa20440222897",
          "dependencies": {},
          "runtimePaths": [
            "desktop/.user-data",
            "desktop/logs",
            "desktop/window.json"
          ]
        }
      ]
    },
    {
      "id": "character-db",
      "version": "0.1.1",
      "name": "人物库",
      "author": "hcy8754939-a11y",
      "description": "内置东方Project 子库，支持查询、增改 177 位角色及 THBWiki 同步。默认按名字和别名自动附加资料，日常词可能误匹配，可关闭「聊天时优先查人物库」。联网补查需安装搜索引擎。",
      "repository": "https://github.com/hcy8754939-a11y/whalelife-community-character-db",
      "installation": "https://github.com/hcy8754939-a11y/whalelife-community-character-db/blob/f5e1998b46db8bcea8b2e0d2b645da44874f025e/README.md",
      "feedback": "https://github.com/hcy8754939-a11y/whalelife-community-character-db/issues",
      "dependencies": [],
      "collected": "2026-12-27",
      "stars": 1,
      "verifiedReleases": [
        {
          "version": "0.1.1",
          "hostRange": "0.1.34",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/hcy8754939-a11y/whalelife-community-character-db/releases/download/v0.1.1/character-db-0.1.1.wlpkg.gz",
          "sizeBytes": 140411,
          "sha256": "5f0ececc95617842f40694883cc8430bee9894baa842e17cfda65a48223a7815",
          "dependencies": {},
          "bundledPluginIds": [
            "character-db/touhou-project"
          ]
        },
        {
          "version": "0.1.0",
          "hostRange": "0.1.34",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/hcy8754939-a11y/whalelife-community-character-db/releases/download/v0.1.0/character-db-0.1.0.wlpkg.gz",
          "sizeBytes": 137431,
          "sha256": "4a5188b591f6e8d1e9756c59f6a21568ff6dbe2e4bca77d919415f8b84fe3cb3",
          "dependencies": {},
          "bundledPluginIds": [
            "character-db/touhou-project"
          ]
        }
      ]
    },
    {
      "id": "selfcare",
      "icon": "assets/community-icons/b97f294cfa09cd5e244470de93695529a493056ae8d0570f8f6b7dbbc9d05341.png",
      "author": "SSSSmallSlimeSmile",
      "name": "自诊",
      "description": "巡检本机插件和服务状态。默认只记录，可设置自动重载名单，仅自动重载名单内的异常插件。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare/issues",
      "dependencies": [],
      "collected": "2026-12-28",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.2.7",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare/releases/download/v0.2.7/selfcare-0.2.7.wlpkg.gz",
          "sizeBytes": 63655,
          "sha256": "0e75222e518cb81d6d98b8d0b80214850b73eb5cefa8ac34a234fe44ba6897f6",
          "dependencies": {}
        },
        {
          "version": "0.2.6",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare/releases/download/v0.2.6/selfcare-0.2.6.wlpkg.gz",
          "sizeBytes": 60919,
          "sha256": "21567aa598e027878980bc914596e50b8e5aa448c4008800a1ac84ccca9fbcce",
          "dependencies": {}
        }
      ],
      "version": "0.2.7",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare/blob/c228408e06698cd1bd09d53660ed8ee3e842820f/README.md"
    },
    {
      "id": "selfcare/loop",
      "icon": "assets/community-icons/8e34a2d52fc247ce1854c30bfc0af72e163d5f4c8e2ee6d073148b71f807e418.png",
      "author": "SSSSmallSlimeSmile",
      "name": "自我迭代",
      "description": "自诊的子插件。按轮记录和接续长任务，可设置停止条件和自动推进间隔。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare-loop",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare-loop/issues",
      "dependencies": [
        "selfcare"
      ],
      "collected": "2026-12-28",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.7",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare-loop/releases/download/v0.1.7/selfcare-loop-0.1.7.wlpkg.gz",
          "sizeBytes": 43602,
          "sha256": "5482e7feee6ee65e75d6dfe37994781d0f59df55b0e4ade83d8e333211534e20",
          "dependencies": {
            "selfcare": "0.2.7"
          },
          "parentCompatibility": "minimum"
        },
        {
          "version": "0.1.6",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare-loop/releases/download/v0.1.6/selfcare-loop-0.1.6.wlpkg.gz",
          "sizeBytes": 42743,
          "sha256": "b5365f9bde6f7841839f1c127d147ae30a12d732e32d5a1906e368054bc24d6e",
          "dependencies": {
            "selfcare": "0.2.6"
          },
          "parentCompatibility": "minimum"
        }
      ],
      "version": "0.1.7",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-selfcare-loop/blob/5654ec41037b1ee5dc412ecfc5d7fbff44bff3d2/README.md"
    },
    {
      "id": "selfcare/wake",
      "icon": "assets/community-icons/7711ca8f1eff738bd559c4405e3fc0ecd09e3043df58e1a71aa6ac388d48bb95.png",
      "author": "SSSSmallSlimeSmile",
      "name": "自我唤醒",
      "description": "自诊的子插件。定时唤醒指定会话，可设置权限、每小时上限、总次数和截止时间。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-wake",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-wake/issues",
      "dependencies": [
        "selfcare"
      ],
      "collected": "2026-12-29",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.2.8",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-wake/releases/download/v0.2.8/selfcare-wake-0.2.8.wlpkg.gz",
          "sizeBytes": 56241,
          "sha256": "31bb97c75715f3da525b82c31a9e1b5d7f7fa6642ca221d13922e0807eabb829",
          "dependencies": {
            "selfcare": "0.2.7"
          },
          "parentCompatibility": "minimum"
        },
        {
          "version": "0.2.7",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-wake/releases/download/v0.2.7/selfcare-wake-0.2.7.wlpkg.gz",
          "sizeBytes": 56026,
          "sha256": "3516731cd08fb0e671b59f33a22d3f09399ddf323cfcbb54a6431fcf51ee5754",
          "dependencies": {
            "selfcare": "0.2.6"
          },
          "parentCompatibility": "minimum"
        }
      ],
      "version": "0.2.8",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-wake/blob/38decaa9cc5476feb889d247b5f2397a6f96f411/README.md"
    },
    {
      "id": "buddy-credits",
      "version": "0.1.36",
      "name": "WorkBuddy",
      "author": "ZweiEins",
      "description": "查看积分和消耗，管理本地反代，随包提供子代理。默认开启自动签到，启用时检查本机已有账号并尝试恢复反代。",
      "repository": "https://github.com/ZweiEins/whalelife-aixi-kan",
      "installation": "https://github.com/ZweiEins/whalelife-aixi-kan/blob/b5c66ba3c4ecfa14e80091dc96faa7f5f5ec4055/README.md",
      "feedback": "https://github.com/ZweiEins/whalelife-aixi-kan/issues",
      "dependencies": [],
      "collected": "2026-12-29",
      "stars": 3,
      "verifiedReleases": [
        {
          "version": "0.1.36",
          "hostRange": ">=0.1.42 <0.2.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/ZweiEins/whalelife-aixi-kan/releases/download/v0.1.36/buddy-credits-0.1.36.wlpkg.gz",
          "sizeBytes": 334613,
          "sha256": "19163ff5cd22b77b95a6fdd2d7486bdc9b6d47be0ad18a134c73bd4d8cad9384",
          "dependencies": {},
          "bundledPluginIds": [
            "buddy-credits/subagent"
          ]
        },
        {
          "version": "0.1.18",
          "hostRange": ">=0.1.35 <0.2.0",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/ZweiEins/whalelife-aixi-kan/releases/download/v0.1.18/buddy-credits-0.1.18.wlpkg.gz",
          "sizeBytes": 109415,
          "sha256": "eff966b0baa36c0c07e888d123b22126999fc8d7ab3a0115a44c306ea4868a94",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "whale-call",
      "icon": "assets/community-icons/5698e53869dd70c73af013a1dda14700f2179af3a34abf2797c9c01d5b25450e.png",
      "version": "0.20.0",
      "name": "鲸语 · WhaleCall",
      "author": "xueheyezi",
      "description": "通过浏览器或手机 PWA 和人格实时语音通话，可绑定音色、衔接聊天记忆。默认关闭，需自备豆包实时语音 API 密钥，使用可能产生费用。",
      "repository": "https://github.com/xueheyezi/whalelife-plugin-whale-call",
      "installation": "https://github.com/xueheyezi/whalelife-plugin-whale-call/blob/6f074c35d7e39ecea5f4e937ea171089a65b8653/README.md",
      "feedback": "https://github.com/xueheyezi/whalelife-plugin-whale-call/issues",
      "dependencies": [],
      "collected": "2026-12-29",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.20.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-call/releases/download/v0.20.0/whale-call-0.20.0.wlpkg.gz",
          "sizeBytes": 1710460,
          "sha256": "1ba3e93c4afd902a422525bf7db12ca825bbd386bebff2c5bcaac29d916b6ddd",
          "dependencies": {}
        },
        {
          "version": "0.20.0",
          "hostRange": "0.1.40",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-call/releases/download/v0.20.0/whale-call-0.20.0.wlpkg.gz",
          "sizeBytes": 1710460,
          "sha256": "1ba3e93c4afd902a422525bf7db12ca825bbd386bebff2c5bcaac29d916b6ddd",
          "dependencies": {}
        },
        {
          "version": "0.20.0",
          "hostRange": "0.1.40",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-call/releases/download/v0.20.0/whale-call-0.20.0.wlpkg.gz",
          "sizeBytes": 1710460,
          "sha256": "1ba3e93c4afd902a422525bf7db12ca825bbd386bebff2c5bcaac29d916b6ddd",
          "dependencies": {}
        },
        {
          "version": "0.19.2",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-call/releases/download/v0.19.2/whale-call-0.19.2.wlpkg.gz",
          "sizeBytes": 1702951,
          "sha256": "6b9d4ab731e0da3390ec29099fbc4ee54403663977c9c26c89c420b85b5bbd5d",
          "dependencies": {}
        },
        {
          "version": "0.19.2",
          "hostRange": "0.1.40",
          "platform": "linux",
          "arch": "x64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-call/releases/download/v0.19.2/whale-call-0.19.2.wlpkg.gz",
          "sizeBytes": 1702951,
          "sha256": "6b9d4ab731e0da3390ec29099fbc4ee54403663977c9c26c89c420b85b5bbd5d",
          "dependencies": {}
        },
        {
          "version": "0.19.2",
          "hostRange": "0.1.40",
          "platform": "linux",
          "arch": "arm64",
          "assetUrl": "https://github.com/xueheyezi/whalelife-plugin-whale-call/releases/download/v0.19.2/whale-call-0.19.2.wlpkg.gz",
          "sizeBytes": 1702951,
          "sha256": "6b9d4ab731e0da3390ec29099fbc4ee54403663977c9c26c89c420b85b5bbd5d",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "people-book",
      "name": "身边人",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "记录称呼、关系、喜好、生日和约定，支持搜索、近期提醒与 JSON 导入导出。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-people-book",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-people-book/blob/d2a6f137ae18b690bdc890d62b5f537ceb5bfafb/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-people-book/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-people-book/releases/download/v0.1.0/people-book-0.1.0.wlpkg.gz",
          "sizeBytes": 38796,
          "sha256": "6bc1111dd414370cbd7058599e33ac6bd3fb8fd5c4a6a6f8cd25998871413757",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "memory-migrator",
      "name": "迁忆",
      "version": "0.1.1",
      "author": "gfdcgjiy",
      "description": "导入角色卡、LivingMemory、JSON、JSONL 和 Markdown 等格式的人格或记忆。可检索本地档案、按批次撤回，也可选择将记忆加入对话。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-memory-migrator",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-memory-migrator/blob/2f2cc30163601645ef367cd2cea8e1641c9a430f/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-memory-migrator/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.1",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-memory-migrator/releases/download/v0.1.1/memory-migrator-0.1.1.wlpkg.gz",
          "sizeBytes": 61560,
          "sha256": "333d3e63b2c9135000c1fe30e0ef4e2678d9ef7711373aab57ead291e42584dd",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "pocket",
      "name": "口袋",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "收藏链接和文字，可抓取网页正文快照。支持标签、搜索和待看列表，收藏保存在本机。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-pocket",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-pocket/blob/df8073d326351a9785d2c30f2143ebf3268c8373/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-pocket/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-pocket/releases/download/v0.1.0/pocket-0.1.0.wlpkg.gz",
          "sizeBytes": 44855,
          "sha256": "53088b237901d88fa0efb4531cb29f27f42ce98a7bf3c62074c45b490c44dbfd",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "flashcards",
      "name": "卡盒",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "用卡片整理错题，按间隔安排复习。支持聊天抽问、复习统计和本地 JSON 导入导出。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-flashcards",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-flashcards/blob/b03656f51d98142885c427b6e562b09ca94d539a/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-flashcards/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-flashcards/releases/download/v0.1.0/flashcards-0.1.0.wlpkg.gz",
          "sizeBytes": 39999,
          "sha256": "00cb21d6a00eace6531067b38ff59378df3bc18a96dcfd30fac647ba73c26abf",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "todo-board",
      "name": "待办板",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "在聊天中记录待办、负责人、截止日期和重复任务。支持看板筛选、复盘与 JSON 导入导出。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-todo-board",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-todo-board/blob/58b0f9215aadd39d8cc3a027c990209f09f7c1d0/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-todo-board/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-todo-board/releases/download/v0.1.0/todo-board-0.1.0.wlpkg.gz",
          "sizeBytes": 34145,
          "sha256": "7e35c8923136bb3a7f7e7dfb16ff9f299f6f3d9e93c75e986bc0466a574c88d0",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "expense-ledger",
      "name": "小账房",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "用聊天记录收支、统计月度账目、设置分类预算和管理 AA 分账。只在本地记账，无需银行或支付账号。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-expense-ledger",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-expense-ledger/blob/2aa653e3a49f69315b1e0d2febf7d55d934ca08a/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-expense-ledger/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-expense-ledger/releases/download/v0.1.0/expense-ledger-0.1.0.wlpkg.gz",
          "sizeBytes": 39166,
          "sha256": "32bc285c0012d7cb0da1b490fa77e8cb5c98192168a9132b30d6546d7076b57b",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "storage-room",
      "name": "杂物间",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "记录物品位置、保修期限和借用人，按标签或文字查找。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-storage-room",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-storage-room/blob/885bfe43b993e4e864a999ced172bb768aea4139/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-storage-room/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-storage-room/releases/download/v0.1.0/storage-room-0.1.0.wlpkg.gz",
          "sizeBytes": 24547,
          "sha256": "8cfe493cafdaa3a30e12ed01f29f0cf3dcdf89aa2fc12636c4d6e52b32def439",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "calendar-bridge",
      "name": "日历桥",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "导入 .ics 课表、考试和日程，按日期或关键词查询，支持导出 .ics。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-calendar-bridge",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-calendar-bridge/blob/078957d1dac2bc4784c1ab0576380e7cbf9e7c0a/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-calendar-bridge/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-calendar-bridge/releases/download/v0.1.0/calendar-bridge-0.1.0.wlpkg.gz",
          "sizeBytes": 24798,
          "sha256": "82cf8268b4930c060000b657456e46bbb4841069feeefb840282a0a87a3e60bc",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "watchtower",
      "name": "瞭望台",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "监视公开 RSS、Atom、GitHub Release 和网页文字变化，将新条目集中到本机收件箱。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-watchtower",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-watchtower/blob/532034c05abe13bdd584131f64ddaa9f4229e3a7/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-watchtower/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-watchtower/releases/download/v0.1.0/watchtower-0.1.0.wlpkg.gz",
          "sizeBytes": 31625,
          "sha256": "0912f160dc3f59e46120ab1cb023d79e7cf0fbc701ad5dcd0520b83b8d0d21cb",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "escort",
      "name": "护航",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "查看 CPU、内存和 NVIDIA 显卡及显存占用，按自定阈值提示当前是否适合运行重任务。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-escort",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-escort/blob/a3c9e9226bb583ad9c0aae7fbfef63535fbe617b/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-escort/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-escort/releases/download/v0.1.0/escort-0.1.0.wlpkg.gz",
          "sizeBytes": 23601,
          "sha256": "3545c983dbcb861f0825f1b33648240b3e7480c244eaa43a55a0b3895ed32ae1",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "desk",
      "name": "书桌",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "在本机索引 TXT、Markdown、DOCX、EPUB 和简单 PDF。全文检索结果附带文件和段落或页码引用。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-desk",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-desk/blob/80a856d9c8f6de5b5a3ab3d80bb41a8666250579/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-desk/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-desk/releases/download/v0.1.0/desk-0.1.0.wlpkg.gz",
          "sizeBytes": 27568,
          "sha256": "4355bc9ba5d4dd1f7c7d4793f58ea0da485aee5fe6fcd1a8b6ad187fbd88211c",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "dock",
      "name": "鱼塘码头",
      "version": "0.1.0",
      "author": "gfdcgjiy",
      "description": "通过本机共享目录，在同一台电脑的多个 WhaleLife 实例间按地址发送文字、链接、任务和文件。",
      "repository": "https://github.com/gfdcgjiy/whalelife-plugin-dock",
      "installation": "https://github.com/gfdcgjiy/whalelife-plugin-dock/blob/bda753d79c77669985f56620b34d81f215258a12/README.md",
      "feedback": "https://github.com/gfdcgjiy/whalelife-plugin-dock/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.1.0",
          "hostRange": "0.1.40",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/gfdcgjiy/whalelife-plugin-dock/releases/download/v0.1.0/dock-0.1.0.wlpkg.gz",
          "sizeBytes": 25978,
          "sha256": "4328a1b53cabbc8e09278d269f2d41d96504fa74d1f0aa6d5fda4d9116dd28b7",
          "dependencies": {}
        }
      ]
    },
    {
      "id": "hands",
      "author": "SSSSmallSlimeSmile",
      "name": "手",
      "description": "高权限工具，可列目录、读写文件、执行 PowerShell 命令和 Node.js 脚本。目录限制只约束文件路径和工作目录，命令以当前用户权限运行。",
      "repository": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-hands",
      "feedback": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-hands/issues",
      "dependencies": [],
      "collected": "2026-12-30",
      "stars": 0,
      "verifiedReleases": [
        {
          "version": "0.2.14",
          "hostRange": "0.1.42",
          "platform": "win32",
          "arch": "x64",
          "assetUrl": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-hands/releases/download/v0.2.14/hands-0.2.14.wlpkg.gz",
          "sizeBytes": 46362,
          "sha256": "ff8548ca1d830a01b4994b7ad5309b11b9d765df34145a2577d7155aa22b66e1",
          "dependencies": {}
        }
      ],
      "version": "0.2.14",
      "installation": "https://github.com/SSSSmallSlimeSmile/whalelife-plugin-hands/blob/dc039509eb1782be951ab8ce1aba1921dd2b3f17/README.md"
    }
  ]
};
