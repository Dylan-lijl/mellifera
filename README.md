# 🐝 Mellifera（蜂联）

**Multi-Protocol Multiplexed Reverse Proxy System**

多协议多路复用反向代理系统，基于 Electron、Node.js、Vue 3 和 TypeScript 开发，提供图形化的端口映射与内网穿透能力。

## ✨ 项目特性

- **TCP / UDP 转发**：支持 TCP、UDP 两种传输协议。
- **内网穿透**：通过公网服务器访问内网中的目标服务。
- **多路复用**：通过统一连接承载多个映射会话。
- **动态端口**：支持自动分配监听端口。
- **连接认证**：通过 Token 对客户端进行身份认证。
- **连接管理**：实时查看客户端、通道及连接状态。
- **端口映射管理**：支持映射规则的创建、修改、启用和禁用。
- **跨平台支持**：支持 Windows、Linux 和 macOS。
- **图形化管理**：提供基于 Electron 的桌面管理界面。

## 🏗️ 系统架构

```mermaid
flowchart LR
    A[访问端] -->|TCP / UDP| B[公网服务端]
    B <-->|多路复用隧道| C[内网客户端]
    C <-->|TCP / UDP| D[目标服务]
```

### 工作原理

1. 公网服务端启动并监听指定端口。
2. 内网客户端主动连接服务端并完成身份认证。
3. 客户端配置需要暴露的目标服务及映射规则。
4. 服务端根据映射规则监听对应的公网端口。
5. 外部访问请求通过隧道转发至内网目标服务。
6. 目标服务的响应数据通过隧道返回访问端。

## 📦 项目结构

```text
mellifera/
├── .github/
│   └── workflows/          # GitHub Actions 自动构建
├── common/                 # 公共模块
│   ├── src/                # 类型、协议、实体及公共工具
│   └── package.json
├── render/                 # Vue 3 渲染进程
│   ├── src/
│   └── package.json
├── server/                 # Node.js 服务及 Electron 主进程
│   ├── src/
│   └── package.json
├── dev-all.mjs             # 开发环境启动脚本
├── dev.config.mjs          # 开发环境配置
├── package.json            # npm 工作区配置
├── package-lock.json       # 依赖锁定文件
├── tsconfig.base.json      # TypeScript 基础配置
├── LICENSE
└── README.md
```

## 🛠️ 技术栈

| 技术 | 用途 |
| --- | --- |
| Node.js | 服务端运行环境 |
| Electron | 跨平台桌面应用 |
| Vue 3 | 前端框架 |
| TypeScript | 开发语言 |
| Vite | 构建工具 |
| Naive UI | UI 组件库 |
| SQLite3 | 本地数据库 |
| Sequelize | ORM 框架 |
| WebSocket | 双向通信 |
| Zod | 数据校验 |
| electron-builder | 应用打包 |
| GitHub Actions | 自动化构建 |

## 🚀 快速开始

### 环境要求

- Node.js 24
- npm 11
- Git

### 克隆项目

```bash
git clone https://github.com/Dylan-lijl/mellifera.git
cd mellifera
```

### 安装依赖

项目采用 npm Workspaces 管理多个工作区。

```bash
npm ci
```

### 启动开发环境

```bash
npm run dev:all
```

该命令会先构建公共模块，再启动相关开发服务。

## 🔨 项目构建

### 构建公共模块

```bash
npm run build:common
```

### 构建前端

```bash
npm run build:render
```

### 构建桌面端

```bash
npm run build:desktop
```

### 构建全部模块

```bash
npm run build:all
```

## 📦 应用打包

### Windows

```bash
npm run pack:win -w server -- --x64
```

### macOS

```bash
npm run pack:mac -w server -- --arm64
```

```bash
npm run pack:mac -w server -- --x64
```

### Linux

```bash
npm run pack:linux -w server -- --x64
```

```bash
npm run pack:linux -w server -- --arm64
```

### 输出目录

打包产物默认输出至：

```text
server/release/${version}/
```

例如：

```text
server/release/1.1.0-alpha.1/
```

## 💻 支持的平台

| 平台 | x64 | ARM64 | 安装格式 |
| --- | --- | --- | --- |
| Windows | ✅ | — | EXE |
| macOS | ✅ | ✅ | DMG |
| Linux | ✅ | ✅ | AppImage、DEB |

具体可用版本以 [GitHub Releases](https://github.com/Dylan-lijl/mellifera/releases) 为准。

## 📖 使用说明

### 1. 启动服务端

在具有公网访问能力的设备上启动 Mellifera，配置服务监听端口。

默认服务端口：

```text
7000
```

确保服务器防火墙及安全组允许对应端口的访问。

### 2. 配置客户端连接

填写服务端连接信息：

| 参数 | 说明 |
| --- | --- |
| 名称 | 连接名称 |
| 主机 | 服务端 IP 或域名 |
| 端口 | 服务端监听端口 |
| Token | 身份认证凭据 |
| 启用 | 是否启用该连接 |
| 描述 | 连接备注 |

### 3. 创建端口映射

| 参数 | 说明 |
| --- | --- |
| 名称 | 映射规则名称 |
| 协议 | TCP / UDP |
| 监听端口 | 公网服务端监听端口，0 表示动态分配 |
| 目标主机 | 内网目标服务地址 |
| 目标端口 | 内网目标服务端口 |
| 启用 | 是否启用映射 |
| 描述 | 映射规则备注 |

### 4. 访问内网服务

例如，将内网 Web 服务映射到公网。

| 配置项 | 示例 |
| --- | --- |
| 服务端地址 | `example.com` |
| 协议 | TCP |
| 监听端口 | `8080` |
| 目标主机 | `192.168.1.100` |
| 目标端口 | `80` |

映射启动后，通过以下地址访问：

```text
http://example.com:8080
```

实际数据转发路径：

```text
访问端
  │
  ▼
example.com:8080
  │
  ▼
Mellifera 服务端
  │
  ▼
Mellifera 客户端
  │
  ▼
192.168.1.100:80
```

## 🔌 协议设计

Mellifera 使用自定义 RPC 通信协议，实现控制指令与业务数据的传输。

协议支持：

- 请求与响应
- 消息确认
- 消息压缩
- 数据分片
- CRC16 校验
- 连接认证
- 通道管理
- 会话管理
- 超时处理

## 🔄 自动化构建

项目使用 GitHub Actions 实现跨平台自动化构建。

构建流程：

```mermaid
flowchart TD
    A[代码提交] --> B[安装 Node.js]
    B --> C[安装项目依赖]
    C --> D[构建 common]
    D --> E[构建 render]
    E --> F[构建 desktop]
    F --> G[Windows]
    F --> H[macOS]
    F --> I[Linux]
    G --> J[上传构建产物]
    H --> J
    I --> J
```

查看构建状态：[GitHub Actions](https://github.com/Dylan-lijl/mellifera/actions)

## 🔒 安全建议

- 使用高强度 Token，避免使用默认或弱密码。
- 仅开放必要的公网端口。
- 合理配置服务器防火墙及安全组。
- 避免将数据库、管理后台等敏感服务直接暴露至公网。
- 定期更新应用版本。
- 根据实际网络环境配置访问控制策略。

## 🗺️ 开发计划

- [x] TCP 端口转发
- [x] UDP 端口转发
- [x] 客户端身份认证
- [x] 多路复用通信
- [x] 图形化映射管理
- [x] 连接状态同步
- [x] 跨平台桌面应用
- [x] GitHub Actions 自动构建
- [ ] 插件系统
- [ ] 插件界面扩展
- [ ] 数据包处理插件
- [ ] 更多协议支持
- [ ] 流量统计与可视化

## 🤝 参与贡献

欢迎通过 Issue 和 Pull Request 参与项目开发。

- [提交问题](https://github.com/Dylan-lijl/mellifera/issues)
- [提交代码](https://github.com/Dylan-lijl/mellifera/pulls)

## 📄 License

本项目采用 [MIT License](./LICENSE) 开源许可证。

---

**Mellifera（蜂联）—— 连接内网，打破网络边界。**