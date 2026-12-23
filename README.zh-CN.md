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

**Tailfin（尾翼）是一款用 Three.js 和 WebGPU 构建的开源飞行模拟器，在本机浏览器中运行。** 从瑞士雪山上空出发，沿挪威海岸飞行，或在黄昏看曼哈顿的街灯逐一亮起。你可以探索 322 个目的地，改变天气，从七个机位拍下沿途风景。

Tailfin 专注于空中观光和飞行摄影，通过辅助操控让新手也能轻松上手。它不适用于真实飞行训练。

## 首次飞行

### 桌面版

[下载 Tailfin](https://tailfin.felixpy.com/#download)，选择 Windows x64 或 macOS（Apple 芯片或 Intel）。需要启用 WebGPU 和硬件加速，地图需要联网加载。无需安装 Git 或 Node.js。

[启动器](docs/releases.md#startup-and-shutdown)会依次尝试 Chrome、Edge、Safari（仅 Mac）和 Firefox。如果都无法打开，则尝试系统默认浏览器。

Windows 版本未签名，Mac 版本未经公证。文件校验、系统提示和版本说明见[安装与更新](docs/releases.md#installation)。

### 用 AI Agent 从源码运行

将下面这句话发给 Codex、Claude Code 或其他 AI 编程助手。

```text
请在本机安装并启动 https://github.com/felixpy/tailfin，自动补齐所需环境，然后用已启用 WebGPU 的桌面浏览器打开游戏。
```

### 手动从源码运行

准备好 [Git](https://git-scm.com/install/)、[Node.js](https://nodejs.org/en/download)（推荐 24，也支持 22.22+）和 [pnpm](https://pnpm.io/installation)。推荐使用 [fnm](https://github.com/Schniz/fnm) 管理 Node.js 版本。

在 Windows 的命令提示符或 macOS、Linux 的终端中运行以下命令。

```sh
git clone https://github.com/felixpy/tailfin.git
cd tailfin
pnpm install
pnpm dev
```

保持终端运行，用已启用 WebGPU 和硬件加速的 Chrome、Edge、Safari（仅 Mac）或 Firefox 打开终端显示的本地地址，通常是 [localhost:5173](http://localhost:5173/)。仓库已包含飞机和音效，地图会在飞行中联网加载。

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

**飞行模型**　进入游戏时，飞机已在空中。地形保护会让飞机与地面保持一定距离。起落架的收放动画不影响操控。目前不模拟起飞、着陆、坠毁或尾旋。

**辅助**　四架固定翼飞机默认使用辅助模式，俯仰角和坡度都有限制。放下襟翼后，最低和最高速度都会降低。松开按键后飞机自动回平。要保持当前姿态，可在**飞行**中关闭**自动回平**。

**[进阶](docs/flight.md#advanced-handling)**　在**飞行 → 操纵方式**中选择**进阶**，再按 <kbd>P</kbd> 关闭自动驾驶。你可以直接控制滚转速率、迎角和油门。按 <kbd>H</kbd> 查看油门位置（**THR**）。松开按键后机翼不会自动回平，拉杆过猛可能导致失速。

**飞行高度**　在**飞行**中设置目标高度。进阶模式下，预选高度只在开启自动驾驶时生效。每种载具都有自己的[巡航高度和升限](docs/flight.md)。四架飞机手动飞行时可比选高上限再高 15%。重置会回到当前载具的巡航高度。

在**机库 → 涂装工坊**里可以旋转飞机、挑选配色，自定义航空公司和社交账号。每架飞机分别保存自己的涂装。C-17 的降落伞沿用尾翼标识。自定义名称有多个词时，取首尾两词的首字母。单个词或连续中文取前两个字符。

轻点按键微调姿态。按住 <kbd>L</kbd> 让机翼回平。进阶模式下仍需自己控制俯仰。

| 操作            | 键盘与鼠标                                            | 标准手柄                                                |
| --------------- | ----------------------------------------------------- | ------------------------------------------------------- |
| 抬头 / 低头     | <kbd>W</kbd> <kbd>S</kbd> / <kbd>↑</kbd> <kbd>↓</kbd> | <kbd>LS</kbd> <kbd>↓</kbd> <kbd>↑</kbd>                 |
| 快速拉升 / 俯冲 | <kbd>⇧</kbd> <kbd>W</kbd> / <kbd>⇧</kbd> <kbd>S</kbd> | —                                                       |
| 向左 / 向右滚转 | <kbd>A</kbd> <kbd>D</kbd> / <kbd>←</kbd> <kbd>→</kbd> | <kbd>LS</kbd> <kbd>←</kbd> <kbd>→</kbd>                 |
| 向左 / 向右偏航 | <kbd>Q</kbd> <kbd>E</kbd>                             | <kbd>LB</kbd> <kbd>RB</kbd> / <kbd>←</kbd> <kbd>→</kbd> |
| 加油门 / 收油门 | <kbd>=</kbd> <kbd>-</kbd>                             | <kbd>RT</kbd> <kbd>LT</kbd>                             |
| 姿态回平        | <kbd>L</kbd>                                          | —                                                       |
| 自动驾驶        | <kbd>P</kbd>                                          | <kbd>A</kbd>                                            |
| 起落架          | <kbd>G</kbd>                                          | <kbd>X</kbd>                                            |
| 襟翼            | <kbd>X</kbd>                                          | <kbd>B</kbd>                                            |
| 专属动画        | <kbd>V</kbd>                                          | <kbd>D-pad</kbd> <kbd>↓</kbd>                           |
| 挥手致意        | <kbd>J</kbd>                                          | —                                                       |
| 切换机位        | <kbd>1–7</kbd>                                        | <kbd>Y</kbd>                                            |
| 环顾四周        | <kbd>拖动</kbd>                                       | <kbd>RS</kbd>                                           |
| 重置            | <kbd>R</kbd>                                          | —                                                       |

按住 <kbd>Shift</kbd> + <kbd>W</kbd> 快速拉升，按住 <kbd>Shift</kbd> + <kbd>S</kbd> 俯冲，同时可以用 <kbd>A</kbd> 和 <kbd>D</kbd> 左右滚转。辅助模式下，每架飞机保留各自的俯仰限制。可试用[俯冲与拉升拍摄脚本](examples/vertical-flight.json)。

后拉左摇杆（LS）抬头，前推低头。右摇杆（RS）控制视角。驾驶固定起落架机型时，起落架快捷键也可以调整襟翼。

在**飞行 → 快捷键**中查看当前机型的专属动作。按 <kbd>V</kbd> 或手柄十字键下触发。

四架飞机默认由内置的 **Kite 机器人**驾驶。在**机库**中点**驾驶员**，可以换成战斗机飞行员，也可以让座位空着。驾驶员和涂装可分别选择。飞行中按 <kbd>J</kbd> 挥手，按 <kbd>2</kbd> 从舱内看，骑龙时按 <kbd>3</kbd> 看骑手回头挥手。

- **Vesper Wyvern** 默认全速前进，平飞约 488 节（904 公里/小时）。在**机库 → 坐骑**中，点**骑手**选择战斗机飞行员（默认）、Kite 机器人、宇航员或无骑手。点**涂装**可以独立选择烬红、霜蓝或铜绿。按 <kbd>2</kbd> 看鞍上视角，按 <kbd>3</kbd> 看骑手特写（空鞍时看龙头），按 <kbd>4</kbd> 看伴飞视角。按住 <kbd>−</kbd> 减速滑翔，按住 <kbd>=</kbd> 加速，按 <kbd>V</kbd> 喷火。Vesper 和宇航员是[两个独立的随附插件](docs/plugins.md)。
- **安-225「梦」**默认背负「暴风雪号」。按一次，暴风雪号在机背上点火，随后脱离支架，拉开距离后抬头爬升至 100 公里。你继续驾驶安-225，跟拍结束后随时可以再按一次重新搭载，保留当前航程。[背负运输](docs/assets.md#an-225-and-buran-visual-references)有真实原型，空中发射是游戏的虚构演绎。
- **C-17** 分两列投下 12 托救援物资。跟拍结束后，物资继续下降。空中距飞机超过 12 公里，或落地满 30 秒后，物资在离开视野时回收。驾驶舱自动驾驶面板两侧的小屏会显示舱门、跳板状态和剩余托数。

自动驾驶时，镜头跟随专属动作，结束后回到原机位。按 <kbd>Space</kbd> 暂停，拖动、缩放取景，再按一次继续。飞行中切换机位会结束跟拍，也可以在**飞行**中关闭**自动跟拍**。

- **机位**　<kbd>1</kbd>–<kbd>5</kbd> 切换机内外视角，<kbd>6</kbd> 地标特写，<kbd>7</kbd> 地标跟拍。拖动鼠标环顾四周，用滚轮缩放。在 <kbd>1</kbd> 号机位，左键拖动可以绕载具一周、俯拍或仰拍，右键拖动平移画面。松手保留构图，再按 <kbd>1</kbd> 回到默认追尾视角。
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
