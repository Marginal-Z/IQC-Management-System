# IQC REST API v1

所有业务路径以 `/api/v1` 开头，日期为 ISO 8601 UTC。除健康检查、登录和刷新外，需发送 `Authorization: Bearer <accessToken>`。服务端在每次请求重新校验账号和功能权限，列表可见范围也在服务端限制。

统一响应：`{"code":"OK","message":"success","data":...}`。错误返回对应 HTTP 状态，`code` 和 `message` 为可本地化错误 key，`data` 为校验详情或冲突对象。

## 认证

| 方法 | 路径 | 输入 / 行为 |
| --- | --- | --- |
| GET | `/health` | 服务状态及是否存在用户 |
| POST | `/auth/login` | `{username,password}`，返回 accessToken、expiresAt、user |
| POST | `/auth/refresh` | 浏览器使用 HttpOnly SameSite cookie；Android 使用 `{refreshToken}` |
| POST | `/auth/logout` | 撤销当前会话 |
| GET | `/auth/me` | 当前账号与实时权限 |
| POST | `/auth/password` | `{currentPassword,password}`，新密码至少 12 位；撤销全部会话 |

访问令牌 15 分钟、刷新令牌 7 天，刷新成功立即轮换两者。Android 请求需带 `X-Client-Type: android`，登录/刷新响应才在 JSON 内包含刷新令牌。浏览器不持久化访问令牌，刷新令牌使用 HttpOnly cookie。密码以随机盐 scrypt 散列保存。

## 幂等与分页

所有页面和 APP 写请求发送随机 `Idempotency-Key`。收料、领单、分派、判定、审批、处置、更正、复检、基础数据及配置修改均由数据库事务保存幂等结果。相同用户、相同键和相同路径/内容返回原结果；同键内容变化返回 `409 error.idempotencyConflict`。网络失败后的重试必须沿用原键，不可每次生成新键。上传附件不创建业务单据，失败可重试，未绑定附件不会出现在业务记录中。

分页参数为 `page`（从 1 起）、`pageSize`（1–100，默认 25）、`q`。列表返回 `{items,total,page,pageSize}`。没有删除检验记录、关闭单据或审计日志的接口。

## 基础数据与配置

| 方法 | 路径 | 权限 / 说明 |
| --- | --- | --- |
| GET | `/catalog` | 业务可用的启用物料、供应商、字典、检验员及系统参数 |
| GET / POST | `/materials`, `/suppliers`, `/templates`, `/label-rules`, `/dictionaries` | `master.manage`；分页读取 / 新建 |
| PUT | `/<entity>/:id` | 更新基础数据，引用由数据库外键校验 |
| GET | `/materials/import-template`, `/suppliers/import-template` | 下载 XLSX 列名模板 |
| POST | `/materials/import`, `/suppliers/import` | multipart 的 `file` 字段，最多 5MB、5000 行，拒绝公式，整批原子提交 |
| GET / POST | `/departments` | `users.manage`，禁止循环父部门 |
| PUT | `/departments/:id` | 更新部门 |
| GET / POST | `/users` | `users.manage`，新用户必填 username/name/password/roleId/active |
| PUT | `/users/:id` | 更新账号，password 留空时不变；不能停用自己或变更自己角色 |
| GET | `/roles` | 返回角色及可配置权限点 |
| PUT | `/roles/:id` | `{name,permissions:[]}`，至少保留一个可管理用户的有效账号 |
| GET / PUT | `/settings` | `settings.manage`，时区、提醒分钟数、必填策略、保留参数 |
| GET | `/audit` | `audit.read`，只读、分页、支持 q 搜索操作/对象/操作人 |

字段以 camelCase 传输。物料字段：`code,description,category,specification,unit,supplierId,templateId,active`。供应商字段：`code,name,contact,phone,active`。

模板字段：`name,category,sampling,sampleValue,active,items[]`。sampling 为 `all|fixed|ratio`；ratio 的 sampleValue 不能超过 100。检验项为：

```json
{"id":"item-unique-id","name":"直径","method":"卡尺","type":"quantitative","lower":9.5,"upper":10.5,"unit":"mm","photoRequired":false}
```

定性项 type 为 `qualitative`，上下限为 null。定量项至少有一个上下限，下限不能大于上限。待检单在创建时保存模板快照，后续修改模板不影响已有单据。

标签规则字段：`name,supplierId,barcodeType,format,delimiter,mapping,active`，format 为 `delimited|json`，mapping 支持 `materialCode,supplierCode,batch,quantity,deliveryNo,po,unit,productionDate`；日期解析字段当前仅供扩展，不写入收料实体。

## 收料和检验

| 方法 | 路径 | 输入与权限 |
| --- | --- | --- |
| POST | `/labels/parse` | `{raw,supplierId?,barcodeType?}`，`receipts.create` |
| POST | `/receipts` | 见下方，`receipts.create` |
| GET | `/orders` | `orders.read`，除分页外支持 status、group=completed、history、overdue、material、batch、supplier、deliveryNo、po、from、to |
| GET | `/orders/:id` | 含模板快照、结果、审批、附件、事件链、更正 |
| POST | `/orders/:id/claim` | `{}`，`orders.claim`，只能领取未被其他人占用的待检单 |
| POST | `/orders/:id/assign` | `{inspectorId}`，`orders.assign`，只允许待检/检验中 |
| POST | `/orders/:id/judgment` | 最终判定与全部项目，`orders.inspect`，必须为实际领单人 |
| POST | `/orders/:id/approval` | `{decision:"approved|rejected",comment}`，`approvals.review`，驳回必须有意见 |
| POST | `/orders/:id/disposition` | `{disposition:"release|quarantine|return",note}`，`orders.dispose` |
| POST | `/orders/:id/corrections` | `{note}`，`orders.correct`，追加而非覆盖 |
| POST | `/orders/:id/reinspection` | `{}`，`orders.reinspect`，只允许原单已关闭，返回新单 |

收料示例：

```json
{"materialId":"...","supplierId":"...","batch":"LOT-01","quantity":100,"unit":"pcs","deliveryNo":"DN-01","po":"PO-01","note":"","attachmentIds":[],"confirmDuplicate":false}
```

同一供应商、料号、批次、送货单重复时返回 `409 error.duplicateReceipt` 并附既有单号。用户明确确认后以新幂等键提交 `confirmDuplicate:true`。单号序号按 UTC 日期生成。

判定示例：

```json
{"verdict":"passed","reason":"","confirmOverride":false,"results":[{"itemId":"item-unique-id","value":"10","verdict":"passed","attachmentIds":[]}]}
```

整单 verdict 为 `passed|failed|awaiting_approval`；每项为 `passed|failed`。定量项目的单项判定必须与实测值/上下限一致。整单合格但存在单项不合格时，需用户确认并传 `confirmOverride:true`，审计保存该确认。失败和特采申请必须提供 reason。

原始状态为 `pending → inspecting → passed / failed / awaiting_approval`，审批转为 `concession / failed`，处置后为 `closed`。关闭前的 verdict 会保留。超时仅是 overdue 标记。

## 附件、消息与统计

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| POST | `/attachments` | multipart `file`，JPEG/PNG/WebP，最大 5MB，前端先压缩；返回引用 ID |
| GET | `/attachments/:id` | 验证上传人或单据可见权限后返回照片 |
| GET | `/notifications` | 当前账号分页消息与 unread 数量 |
| POST | `/notifications/read` | `{ids?:[]}`，缺省全部已读，不能修改其他人的消息 |
| GET | `/dashboard` | 可见业务范围的统计、待检提醒、最近完成与 receivedToday/receivedTodayOrders，按系统时区计算今日 |
| GET | `/reports?from=&to=` | `reports.read`，供应商质量（按供应商 ID 区分同名主体）、时效（从检验单建立到判定）、不合格项分布 |
| GET | `/exports/records` | `reports.read`，最大 10000 行 CSV，处理公式注入字符 |

WebSocket 为 `/api/v1/events`，Android 通过 Authorization 头认证；浏览器连接后 5 秒内发送 `{"type":"auth","token":"..."}`。收到 `{"type":"notifications","unread":2,"messages":[...]}`。服务器 5 秒检查连接、权限、会话及持久化未读消息；访问令牌过期会以 4401 关闭，客户端刷新令牌后重连。消息 ID 稳定，客户端不得把重连补发当成新事件重复创建通知。

## 常见错误

400：`error.validation`, `error.incomplete`, `error.reasonRequired`, `error.measurement`, `error.measurementVerdict`, `error.photoRequired`, `error.noTemplate`, `error.reference`。

401：`error.credentials`, `error.unauthorized`。403：`error.forbidden`, `error.origin`。404：`error.notFound`。409：`error.state`, `error.exists`, `error.duplicateReceipt`, `error.confirmOverride`, `error.disposition`, `error.idempotencyConflict`。413：`error.fileSize`。422：`error.scanUnknown`。429：`error.rateLimit`。
