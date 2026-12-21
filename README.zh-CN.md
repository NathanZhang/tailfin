<h1 align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/tailfin-still.webp">
    <source type="image/avif" srcset="docs/media/tailfin.avif">
    <img src="docs/media/tailfin.webp" width="100%" alt="Tailfin 尾翼 · 环球飞行模拟器">
  </picture>
</h1>

<p align="center">
  <a href="https://github.com/felixpy/tailfin/actions/workflows/ci.yml"><img alt="CI" height="20" src="https://img.shields.io/github/actions/workflow/status/felixpy/tailfin/ci.yml?branch=main&label=CI&logo=githubactions&logoColor=white"></a>
  <a href="docs/architecture.md"><img alt="WebGPU · Three.js" src="https://img.shields.io/badge/WebGPU-Three.js-267494?logo=threedotjs" height="20"></a>
  <a href="tsconfig.json"><img alt="TypeScript · strict" src="https://img.shields.io/badge/TypeScript-strict-3178c6?logo=typescript&logoColor=white" height="20"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/github/license/felixpy/tailfin?label=License&color=536a7c" height="20"></a>
  <a href="https://github.com/felixpy/tailfin/stargazers"><img alt="GitHub Star 数" src="https://img.shields.io/github/stars/felixpy/tailfin?style=flat&label=Stars&logo=github&color=c08532" height="20"></a>
</p>

<p align="center">
  <a href="README.md">🇺🇸&nbsp; English</a>
  &nbsp; · &nbsp;
  <strong>🇨🇳&nbsp; 简体中文</strong>
</p>

**Tailfin（尾翼）是一款在浏览器中运行的 WebGPU 飞行模拟器。** 从瑞士雪山上空出发，沿挪威海岸飞行，或在黄昏看曼哈顿的街灯逐一亮起。你可以探索 322 个目的地，改变天气，从七个机位拍下沿途风景。

Tailfin 专注于空中观光和飞行摄影，通过辅助操控让新手也能轻松上手。它不适用于真实飞行训练。

## 首次飞行

### AI Agent

将下面这句话发给 Codex、Claude Code 或其他 AI 编程助手。

```text
请在本机安装并启动 https://github.com/felixpy/tailfin，自动补齐所需环境，然后用 Chrome 打开游戏。
```

### 手动安装

准备好 [Git](https://git-scm.com/install/)、[Node.js](https://nodejs.org/en/download)（推荐 24，也支持 22.22+）和 [pnpm](https://pnpm.io/installation)。推荐使用 [fnm](https://github.com/Schniz/fnm) 管理 Node.js 版本。

在 Windows 的命令提示符或 macOS、Linux 的终端中运行以下命令。

```sh
git clone https://github.com/felixpy/tailfin.git
cd tailfin
pnpm install
pnpm dev
```

保持终端运行，用支持 WebGPU 并开启硬件加速的桌面版 [Chrome](https://www.google.com/chrome/) 打开终端显示的本地地址，通常是 [localhost:5173](http://localhost:5173/)。仓库已包含飞机和音效，地图会在飞行中联网加载。

飞机已在少女峰上空自动巡航。按 <kbd>2</kbd> 进入驾驶舱，拖动鼠标看看四周，再按 <kbd>K</kbd> 拍下第一张照片。

按 <kbd>Esc</kbd> 打开飞行菜单。点击地球图标可切换 13 种界面语言。在**画质**里可以保留自动模式，也可以指定固定档位。

> **请勿直接使用默认配置对外提供服务。** 部分地图数据和地名搜索依赖免费的公共服务。多人同时访问会增加服务提供商的带宽消耗和服务器负载，还可能超出[使用限额](docs/third-party.md)，影响其他用户。

## 目的地

启动本地服务后，点击照片即可飞往**罗弗敦群岛**、**黄石公园**或**曼哈顿**。

<p align="center">
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=lofoten-islands"><img src="public/assets/atlas/europe/lofoten-islands.webp" width="32%" alt="飞往挪威罗弗敦群岛"></a>
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=yellowstone-spring"><img src="public/assets/atlas/north-america/yellowstone-spring.webp" width="32%" alt="飞越黄石公园大棱镜温泉"></a>
  <a href="http://localhost:5173/?flight=tf:version=1;landmark=new-york-manhattan"><img src="public/assets/atlas/north-america/new-york-manhattan.webp" width="32%" alt="俯瞰纽约曼哈顿下城"></a>
</p>

想让朋友从你的机位接着飞，按 <kbd>Esc</kbd>，选择**飞越分享 → 分享**。对方可以在**飞越分享 → 导入**里粘贴含 `#Tailfin` 的整段消息，预览后选择**飞往这里**。[了解分享内容](docs/sharing.md)

## 飞行操作

　　**飞行模型**　进入游戏时，飞机已在空中。所有机型都有地面保护，只有 F-35B 可以着陆。放下襟翼可降低最高速度。目前不模拟坠毁、失速或尾旋。

　　**F-35B 武器**　按 <kbd>I</kbd> 或手柄 <kbd>D-pad</kbd> <kbd>↑</kbd> 在航炮和导弹间切换，松开后再按 <kbd>J</kbd> 或手柄 <kbd>A</kbd> 开火。按 <kbd>H</kbd> 查看武器和余弹，按 <kbd>2</kbd> 进入座舱。起落架须完全收起。按 <kbd>U</kbd> 或手柄 <kbd>D-pad</kbd> <kbd>→</kbd> 补满当前选中的武器，飞行和视角保持不变。「减弱闪光」对两种武器都生效。

　　**GUN 航炮**　默认选中机腹中线的 25 毫米航炮吊舱。按住连射，备弹 220 发，每秒 50 发。座舱绿色瞄准环指示炮轴方向，未补偿提前量或弹道下坠。

　　**AIM-120 导弹**　常规飞行中每按一次发射一枚，共四枚，左右舱交替。L BAY / R BAY 表示对应侧舱门打开、挂架下降，AWAY 表示导弹已离架，RET 表示挂架和舱门收回中。等舱门关闭后可再次发射或补弹。离架前切回航炮会取消发射。显示 SAFE 时请松开开火键，确认起落架已收起并退出 STOVL。导弹离架后先下落，随后点火并小幅爬升。平飞时，从座舱可看到尾焰和烟迹越过机鼻。游戏采用简化弹道，未模拟雷达锁定或目标跟踪。

　　**F-35B 垂直起降**　按 <kbd>V</kbd> 切入 STOVL，飞机会退出自动驾驶并快速减速至悬停。单独按住 <kbd>=</kbd> 上升，按住 <kbd>-</kbd> 下降，松开后稳定高度。悬停时用 <kbd>W</kbd> / <kbd>S</kbd> 前后微调、<kbd>A</kbd> / <kbd>D</kbd> 左右平移、<kbd>Q</kbd> / <kbd>E</kbd> 转向。俯仰和滚转各可达 ±25°。手柄对应操作为左右扳机、左摇杆和肩键。

　　**STOVL 加速与滑行**　同时按住 <kbd>W</kbd> 或 <kbd>S</kbd> 和 <kbd>=</kbd>，飞机会向前或向后加速并略微爬升。游戏中前飞最高 300 节，倒退约 54 节。反向加速会先减速到零，再反向移动。倒退时 HUD 显示 REV。松开 <kbd>=</kbd> 后，飞机保持高度和前后速度滑行。滑行中按 <kbd>-</kbd> 可下降，按 <kbd>L</kbd> 可减速至悬停。

　　**推力与退出悬停**　按 <kbd>H</kbd> 显示 HUD。HUD 和座舱仪表的 THR 显示油门百分比，INC、DEC、HOLD 和 IDLE 分别表示加推、减推、回到悬停配平和地面慢车。再次按 <kbd>V</kbd> 恢复常规飞行时，前飞速度越低，下沉越明显。先向前加速到约 127 节再切换，可避免因退出悬停而掉高度。

　　**F-35B 接地与滑行**　常规平飞时，按 <kbd>G</kbd> 放下起落架。起落架完全放下后，地面保护才会解除。STOVL 模式下，起落架仍会在近地时自动放下。飞行信息中的 AGL 表示轮底离地高度，GND 表示已接地。接地后，飞机会随前轮和两侧主轮下方的地形调整俯仰和侧倾。常规模式下可滑跑着陆，按住 <kbd>-</kbd> 收油减速至停稳。轻加油门滑行，用 <kbd>Q</kbd> / <kbd>E</kbd> 转向。停稳后按 <kbd>V</kbd> 切入 STOVL，再按住 <kbd>=</kbd> 垂直起飞。

在**机库 → 涂装工坊**里可以旋转飞机、挑选配色，自定义航空公司和社交账号。每架飞机分别保存自己的涂装。C-17 的降落伞沿用尾翼标识。自定义名称有多个词时，取首尾两词的首字母。单个词或连续中文取前两个字符。

轻点按键微调姿态，长按持续转弯或改变俯仰角。松开后飞机自动回平。要保持当前姿态，可在**飞行**中关闭**自动回平**。

| 操作            | 键盘与鼠标                                            | 标准手柄                                                |
| --------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| 抬头 / 低头     | <kbd>W</kbd> <kbd>S</kbd> / <kbd>↑</kbd> <kbd>↓</kbd> | <kbd>LS</kbd> <kbd>↓</kbd> <kbd>↑</kbd>                 |
| 向左 / 向右滚转 | <kbd>A</kbd> <kbd>D</kbd> / <kbd>←</kbd> <kbd>→</kbd> | <kbd>LS</kbd> <kbd>←</kbd> <kbd>→</kbd>                 |
| 向左 / 向右偏航 | <kbd>Q</kbd> <kbd>E</kbd>                             | <kbd>LB</kbd> <kbd>RB</kbd> / <kbd>←</kbd> <kbd>→</kbd> |
| 加油门 / 收油门 | <kbd>=</kbd> <kbd>-</kbd>                             | <kbd>RT</kbd> <kbd>LT</kbd>                             |
| 姿态回平        | <kbd>L</kbd>                                          | <kbd>D-pad</kbd> <kbd>←</kbd>（F-35B）                  |
| 自动驾驶        | <kbd>P</kbd>                                          | <kbd>D-pad</kbd> <kbd>↑</kbd>（F-35B 除外）             |
| 起落架          | <kbd>G</kbd>                                          | <kbd>X</kbd>                                            |
| 襟翼            | <kbd>X</kbd>                                          | <kbd>B</kbd>                                            |
| F-35B 切换武器  | <kbd>I</kbd>                                          | <kbd>D-pad</kbd> <kbd>↑</kbd>                           |
| F-35B 开火      | <kbd>J</kbd>                                          | <kbd>A</kbd>                                            |
| F-35B 补弹      | <kbd>U</kbd>                                          | <kbd>D-pad</kbd> <kbd>→</kbd>                           |
| 机型专属操作    | <kbd>V</kbd>                                          | <kbd>D-pad</kbd> <kbd>↓</kbd>                           |
| 切换机位        | <kbd>1–7</kbd>                                        | <kbd>Y</kbd>                                            |
| 环顾四周        | <kbd>拖动</kbd>                                       | <kbd>RS</kbd>                                           |
| 重置            | <kbd>R</kbd>                                          | —                                                       |

后拉左摇杆（LS）抬头，前推低头。右摇杆（RS）控制视角。驾驶固定起落架机型时，起落架快捷键也可以调整襟翼。

在**飞行 → 快捷键**中查看当前机型支持的操作。例如，驾驶 **C-17** 时，按 <kbd>V</kbd> 或手柄十字键下即可分两列投下 12 托救援物资。自动驾驶时，镜头跟随空投过程，结束后回到原机位。物资会继续下降。空中距飞机超过 12 公里，或落地满 30 秒后，物资在离开视野时回收。按 <kbd>Space</kbd> 暂停，拖动、缩放取景，再按一次继续。飞行中切换机位会结束跟拍，也可以在**飞行**中关闭**自动跟拍**。留在驾驶舱时，自动驾驶面板两侧的小屏会显示舱门、跳板状态和剩余托数。

- **机位**　<kbd>1</kbd>–<kbd>5</kbd> 切换机内外视角，<kbd>6</kbd> 地标特写，<kbd>7</kbd> 地标跟拍。拖动鼠标环顾四周，用滚轮缩放。
- **环境**　<kbd>M</kbd> 切换天气，<kbd>T</kbd> 切换时段。在**天气与时间**里还可以减弱闪电亮度。
- **声音**　点击或按键后即可听到引擎声。按 <kbd>B</kbd> 切换电台，收听音乐或在线节目。
- **显示**　<kbd>H</kbd> 切换飞行信息，<kbd>F</kbd> 切换全屏，<kbd>Space</kbd> 暂停。

## 飞行摄影

按 <kbd>K</kbd> 拍照，照片会自动隐藏操作界面。遇到雷暴时，按 <kbd>Shift</kbd> + <kbd>K</kbd> 等待下一道闪电，再按一次即可取消。在**相册**里可以重访机位、下载原片或制作四宫格。按 <kbd>Esc</kbd> 打开**本地存储**，可以查看预计占用、单独清理地图缓存。清除浏览器数据前请先导出照片。

想复现某个镜头，可以参考[录制指南](docs/recording.md#camera-plans)中的示例，了解如何设置机型、光线和运镜。录制工具会逐帧检查地图是否加载完整。

## 参与贡献

带上截图和飞行码，[分享一个飞行视角](https://github.com/felixpy/tailfin/issues/new?template=flyby.yml)。也欢迎[反馈问题](https://github.com/felixpy/tailfin/issues/new?template=bug.yml)或[提出新想法](https://github.com/felixpy/tailfin/issues/new?template=idea.yml)。

从[贡献指南](CONTRIBUTING.md)开始，了解[如何接入飞行器和玩法](docs/architecture.md)，或查看[模型制作流程](docs/assets.md)。

请遵守[社区行为准则](CODE_OF_CONDUCT.md)，涉及安全的问题请[私下报告](SECURITY.md)。

## 贡献者

感谢参与 Tailfin 开发、测试和翻译的每一位朋友。

[![在 GitHub 查看 Tailfin 贡献者](https://raw.githubusercontent.com/felixpy/tailfin/refs/heads/codex/contributors/contributors.svg)](https://github.com/felixpy/tailfin/graphs/contributors)

## Star 历史

<a href="https://www.star-history.com/?repos=felixpy%2Ftailfin">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=felixpy/tailfin&type=date&theme=dark&legend=top-left">
    <img src="https://api.star-history.com/chart?repos=felixpy/tailfin&type=date&legend=top-left" alt="Tailfin 的 GitHub Star 增长趋势" width="100%">
  </picture>
</a>

## 致谢与许可

创作者 [Felix Yang](https://github.com/felixpy) · [𝕏 @gofelixpy](https://x.com/gofelixpy) · [MIT 许可](LICENSE) · [更新记录](CHANGELOG.md)

地图数据来自 OpenFreeMap、© OpenMapTiles 和 [©&nbsp;OpenStreetMap&nbsp;贡献者](https://www.openstreetmap.org/copyright)。卫星影像 © Esri 及其数据提供方、EOX。地形来自 Terrain Tiles on AWS，夜间灯光来自 NASA GIBS。详见[数据、音频来源及第三方条款](docs/third-party.md)。

仅供娱乐。地形、天气和仪表读数均为模拟结果，请勿用于真实导航。
