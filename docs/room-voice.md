# 四人好友房语音（可选，Node.js）
入座后点一次「语音」，按浏览器提示允许麦克风，即可同时开启麦克风和同桌人声；再点一次全部关闭，不分别设置麦克风或扬声器。未点击不访问麦克风。按钮始终叫「语音」，另显示已关闭、授权中、连接中或已开启；授权或连接期间也可再次点击取消。开局、打牌、结算不重建通话。关闭语音、退出房间或关闭页面会停采集、断开连接并关闭人声输出；刷新可回原座位，但必须主动重新开启语音。单人桌、没有配置的服务器与 Worker 不展示语音入口。

开启时背景配乐自动降至原设置的 20%，关闭或开启失败时恢复当前设置，不改音量滑块、不误开已静音的音乐。必要的人声播放授权在同一次点击中准备；浏览器拒绝新媒体元素自动播放时，自动使用已解锁的 Web Audio 输出。两条输出都不可用时全部关闭并提示重试，不留下只开麦、听不见的状态。系统输出设备和音量仍由设备本身控制。

**用的是什么？** 本站提供固定版本的 [PeerJS](https://peerjs.com/docs/) 浏览器 SDK，单进程游戏 Node 服务里挂载仅能在同桌间转发信令的 WebSocket，不使用公共 PeerJS 信令、公共 STUN、付费 SDK 或语音识别。以 WebRTC 直连为先，必要时走自建的 [coturn](https://github.com/coturn/coturn)；这两种路径都不在游戏服务器解码和混音、不录音存档。选择直连意味着同桌的网络端点可能相互可见；应用不录音不等于能禁止对方设备自行录音。

## 开启和关闭
1. 现有单进程 Node 22+ 服务器，在项目目录先执行 `npm ci --omit=dev --ignore-scripts`。默认语音关闭，旧的无依赖启动方式仍可打牌。Worker/D1 可保持原部署，本次没有为它提供信令后端。
2. 为**仅本机测试**可用 `VOICE_ENABLED=1 HOST=127.0.0.1 PORT=8787 node server.mjs`。浏览器访问 localhost 才能请求麦克风。异地手机请用可信 HTTPS 证书；局域网的普通 HTTP IP 可正常打牌，但不能开麦。空 ICE 配置适合本机测试，**不是公网可用承诺**。
3. 正式 Node 进程配置（域名请替换）：
   - `VOICE_ENABLED=1`
   - `VOICE_STUN_URLS=stun:turn.example.org:3478`
   - `VOICE_TURN_URLS=turn:turn.example.org:3478?transport=udp,turn:turn.example.org:3478?transport=tcp`。有 TURN TLS 服务与可信证书，可加 `turns:turn.example.org:5349?transport=tcp`。
   - `VOICE_TURN_SECRET` 从私有环境注入，与 coturn 的 `static-auth-secret` 一致，用至少 32 字符的随机串。不要放进仓库、前端、日志或聊天中。Node 只向当前真人坐席发临时 TURN 用户名/口令（45–60 分钟）：按 15 分钟时间窗发相同凭据，续期变换时间戳但保留服务端通过 HMAC 生成的同一坐席占用标识（不暴露房号或座位凭证，不依赖随机语音连接号，重连和换风位都不会扩增配额）。coturn 的 REST 用户名分隔符须保持默认冒号。信令入场票 30 秒、一次性，活动授权最长 45 分钟，每 30 分钟重新认证坐席并更新 ICE 凭据，无需中断现有通话，续期失败则到期断开。Node 与 coturn 须校时。
4. HTTPS 反向代理继续保留原有游戏路由并将 `/voice/peerjs` 的 **WebSocket Upgrade** 交给同一个进程。例如 NGINX 在对应站点增加：
   ```nginx
   location = /voice/peerjs {
       proxy_pass http://127.0.0.1:8787;
       proxy_http_version 1.1;
       proxy_set_header Host $http_host;
       proxy_set_header Upgrade $http_upgrade;
       proxy_set_header Connection "upgrade";
       proxy_read_timeout 75s;
       access_log off; # WebSocket 握手含短期入场券，勿保存查询串
   }
   ```
   游戏页面、API、SDK、信令同源。不要转发到公共 PeerServer，不要开放一个所有人能列出 ID 的接口。若 CDN、负载均衡器也记完整 URL，请同时禁用这一路径的查询日志。
5. 自建 coturn 的要点：`realm`、`use-auth-secret`、只读私有密钥文件中的 `static-auth-secret`、`fingerprint`、`no-multicast-peers`、关闭管理 CLI。**绝不使用免认证、公开固定用户或允许 loopback peers 的配置**。在有私网接口、反代、云元数据等的主机上，应按 [coturn 配置示例](https://github.com/coturn/coturn/blob/master/examples/etc/turnserver.conf) 将 loopback/内网/链路本地/保留地址（含 IPv6）及所在 VPC/服务的内部地址设为禁止中继目的地；优先独立网络命名空间或外置 TURN。只为 TURN 开放所需的公网监听端口及限定的 UDP relay 范围（例如 49160–49223），有 NAT 时正确设置外网地址映射，勿更改 HOPE 的 443 站点。小规模试运行应启用每坐席占用配额 `user-quota=8` 与全局配额 `total-quota=32`（同一 coturn 实例/realm 内生效）；可设置 `bps-capacity=125000`（coturn 的单位是字节/秒，约 1 Mbit/s；不是整台机器出口的硬保证），具体按峰值调整。先验证正常带认证的中继能用且匿名不可用。离席后服务器立即不再准许该占用加入/续期语音，并通知其余客户端关闭旧通话；静态共享密钥 REST 机制不支持按人即时撤销已发出的 TURN 临时口令，它在原定期限内仍可能有效，已有中继分配也可能存续至释放或到期。旧占用的临时凭据仍共享它原本的 allocation 配额；新合法占用有自己的配额。不得把此机制当作 TURN 会话的即时强制撤销。全局限额与 TURN 分配的合理最大寿命仍为部署必需。
6. 回滚只需移除 `VOICE_ENABLED`/设为 0 并重启进程（避开进行中的牌局）。不需数据库迁移，不影响座位、积分或房规。**本 PR 不包含或执行生产服务器部署、防火墙或 HOPE 变更。**

## 成本与上线验收
四人最多六对连接。直连时游戏服务器只承担入场/心跳和少量协商流量；只有走同机 TURN 的链路占它的媒体出口。浏览器在支持时为每条音频发送设置 24 kbit/s 目标上限；它不是网卡带宽承诺。四人全中继时有 12 个单向音频，协议头、TURN 和受限网络下的重传会额外占带宽。开源免费不等于网络免费。5 Mbit/s 与 HOPE 共用时，最终以异地真机通话的实际网卡出口、丢包及 HOPE 延迟为准。不能把本机测试当作公网实测。

开发回归先 `npm ci --ignore-scripts && npm test && npm run build`。可选端到端测试使用独立安装的 Playwright Core、Chrome、合成麦克风（不使用真人语音）：设置 `PLAYWRIGHT_CORE_PATH` 为该安装路径、`CHROME_PATH` 为 Chrome 可执行文件，运行 `node tools/voice-browser-check.mjs`。设置仅用于该次隔离测试的 TURN URL/共享密钥后，加 `--relay` 强制只用 relay；它只在测试页覆写浏览器 ICE 策略，产品代码永远优先允许直连。4 个独立浏览器上下文经游戏 UI 入座，第 5 个独立房间不互通，逐路检查选定 ICE 类型、音频接收统计；还验证一键开关、准备、开局、刷新回座、离席关麦。测试后关闭进程，不修改已有房间。

可另在**仅本机、独立 coturn 测试实例**（每用户分配额度 1，全局额度 4）运行 `node tools/voice-turn-quota-check.mjs`，验证跨凭据签发窗的同一坐席配额不增加、其他三个坐席资源独立、正常释放后新凭据可工作。完整 `--relay` 浏览器测试还会在隔离测试中快进签发时钟和续期间隔，确认 12 路音频连接保持且续期后仍收到新的音频样本。不能对生产 TURN 执行这些测试。

房间语音的固定版本 SDK 从本域按版本 URL 下载到 HTTP 缓存，再用同源脚本加载，无需放宽站点 CSP；升级 PeerJS 时须同步更新 SDK 版本 URL 与服务器缓存版本。SDK 下载、票据及续期完整响应体各有 12 秒期限，关闭或重连取消不再使用的请求；同一通话仅一个续期请求在途。连接关闭会通知对端并撤销对应信令记录；未知或失效信令不在固定版本 SDK 中积存。可运行 `node tools/voice-lifecycle-check.mjs` 使用本机合成音源、私有临时房间和有界故障模拟验证这些流程、自动播放回退及低矮横屏结算页的一键语音入口。`node tools/room-ui-check.mjs` 验证首页、简化表单、头像选择、同桌同步与五种横竖屏；可用 `YUCI_QA_OUTPUT` 指定截图和真实采集元数据的保存目录。
