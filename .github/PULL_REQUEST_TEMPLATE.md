## 改了什么

<!-- 一句话说明改动内容与动机 -->

## 怎么验证

- [ ] `npx tsc --noEmit` 通过
- [ ] `npx jest --runInBand` 通过（单独串行运行）
- [ ] 涉及 pc-bridge 时：`python -m unittest discover -s tests -t .` 通过
- [ ] 新增/修改行为有对应测试

## 约束自查

- [ ] 没有把 Key / Token 写进 SQLite、日志或 Git
- [ ] 没有新增 DDL / 迁移
- [ ] 没有引入真实个人数据或真实凭据作夹具
- [ ] 子进程调用均为参数列表 + `shell=False`（如涉及）

## 关联 Issue

<!-- 例如 Closes #12 -->
