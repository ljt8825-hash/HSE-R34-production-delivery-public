# 公开上传脱敏与排除说明（Sprint-12 REDACTION-NOTES）

- 原始证据位于本地 `F:\hse-sprint12\evidence\`，未改动；本目录 `evidence/` 为面向公开仓库的副本。
- 扫描范围：`F:\hse-sprint12\evidence\` 全部文件，模式：JWT（`eyJ*.*.*`）、`$env:*` / `process.env.*` 凭据赋值、`password:` / `Password=` / `passphrase` 字面量赋值、私钥块、连接串。
- 所有 token、口令均来自隔离库合成账号的本地测试响应（如 `admin/admin123`、`sprint10_manager`、`wpd12_*`、`sprint12_*`），非生产凭据；为遵守“公开仓库不上传任何 Token/密钥”要求，仍做脱敏处理。

## 1. 已脱敏文件（公开副本中已替换为 `[REDACTED_SYNTHETIC_JWT]` / `[REDACTED_SYNTHETIC_TEST_VALUE]`）

| 文件（evidence/ 相对路径） | 替换处 | 原文件 SHA256 |
|---|---|---|
| `wp-b-migration/HANDOFF.txt` | credential×1 | `5365b06f0366acea2a35fb2718f0ee293fee574db27dfd8d29fc9e2f918807e7` |
| `wp-b-migration/login-sprint12-admin.json` | jwt×3 | `0dde2317904573f1be9d4e33e6e8db029935d2c965f52fbcce12ecd91ad58368` |
| `wp-c-assessment/idempotency-probe.js` | credential×1 | `0149b3bbe7d8f1f8b72aa9c84b89ece60a29bd9083090207cf72025115110f64` |
| `wp-c-assessment/login-admin.json` | jwt×3 | `33dc179bcefa5cd5c96ada75cd4f88b4930d94e9a75b349de38d101171a91718` |
| `wp-c-assessment/logs/admin.token.txt` | jwt×1 | `da83a750ed247feed91f3875f7c3a37b716df1bafc567e7066511fab10551a8e` |
| `wp-c-assessment/recalc-probe.js` | credential×1 | `e9bf56077994e031dc57b02e8aa7c8a64b32953c2a9ea95bb087c8651545a57a` |
| `wp-e-isolation/db-probe.js` | credential×1 | `2ccb79bb0e2b11f02308fbba6dbc9efd073f78ff21ca8b12549ed755892cb50f` |
| `wp-e-isolation/e2e-helpers.ps1` | credential×1 | `22f95f7db1bb5579c2e4eb6ad30bb5127a0ce638b75044522145203bccdb5796` |
| `wp-e-isolation/launch-express.ps1` | credential×5 | `91b259f697b24c0a3be51ebe8bb5cc82e2374f9a4530bf2fa596f92d44973808` |
| `wp-e-isolation/login-wpd12_admin.json` | jwt×3 | `638501ca6c2e45b0c35dd1ef78916a3ec372b35eb440829827cc4f2e440f9cdf` |
| `wp-e-isolation/login-wpd12_inspector.json` | jwt×3 | `3ceb74f438141fc4b8e54e7ad19e912124b3bdd77cd4c677212c23c421c62667` |
| `wp-e-isolation/login-wpd12_manager.json` | jwt×3 | `f56ad9e2ff57c0122f9d871ce91c726c7afc98f615fed0777108aba966152ac6` |
| `wp-e-isolation/login-wpd12_nobind.json` | jwt×3 | `89f3d6cd53ad7ce0c2c71967293f7cb531d00d32c4a2dffba401ef982924318d` |
| `wp-e-isolation/login-wpd12_nobind_wx.json` | jwt×3 | `a65669d8ba638b4d2d85b641cfee3264099286e35b70583ff31728f996979133` |
| `wp-e-isolation/login-wpd12_orgA_admin.json` | jwt×3 | `8a8d9693ec57bea74a757bcfcc74478fbd2634332590f3d112dc94586056ad37` |
| `wp-e-isolation/login-wpd12_orgA_emp.json` | jwt×3 | `58522146763f0af62feb359df299a102cf4e8aa536765ce8c3b4ce1d6a5cb1d9` |
| `wp-e-isolation/login-wpd12_orgB_admin.json` | jwt×3 | `a5a235d5757772ee02a881e665c583cdc3cd7d38b2c88dcb799850389ac4f434` |
| `wp-e-isolation/login-wpd12_orgB_emp.json` | jwt×3 | `13e53b424bd9cc89ebacb81bf144d9f43b75ff3b9f124e080e8888a50ecbdbf3` |
| `wp-e-isolation/run-express-foreground.ps1` | credential×5 | `20c70d5b1c34cffed3a3031c964431d57113d17665a7e6ae77c888c83e7bda9d` |
| `wp-e-isolation/tokens.json` | jwt×9 | `91eafef8708b0f5ebb9a773ee75ab8c50e00ca0dc66ddebc0916ab4d006884fc` |
| `wp-g-miniprogram/contract-audit.json` | credential×3 | `25349f83d9a7cc889c347570864460c342cb99aa5c17c1c23519af7be575afbc` |
| `wp-g-miniprogram/http-contract-results.json` | jwt×3 | `e1cc3fecdecb64c21dcdb7a1b7f61aa777f6d9b4dac0809eea96d6640ce0c471` |
| `wp-g-miniprogram/_probe_attach.cjs` | credential×1 | `d7befe75ad2567475da25f1fba9f54c18d5889c0119fe214e7e6069651cbf47c` |
| `wp-g-miniprogram/_probe_http.cjs` | credential×1 | `748f9d9defdce8ef2b1b0e2e441a7bf8ecb04ee63c0e07d3f2c284d2e27d2da9` |

## 2. 未纳入公开包的文件（本地保留）

| 文件（evidence/ 相对路径） | 大小(字节) | SHA256 | 原因 |
|---|---|---|---|
| `wp-b-migration/test_hse_sprint12_mig_after.dump` | 1060378 | `d5d709e60de528c9052db47cf465058d58e85ef388919068ae9fc448a675f00a` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `wp-b-migration/test_hse_sprint12_mig_v2_after.dump` | 1070056 | `392f1a58928f378343f7f253b170b21619a37255b4efc64f2db2d8af96dfa658` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `wp-d-pc/chrome.pid` | 7 | `ceedc6540784d82853bb9daba29cf310e5127210c87c97ada84584f77f4bdd26` | runtime pid file（无证据价值） |
| `wp-d-pc/server.pid` | 7 | `26e4afe52f6ff811ec97b053f05cf7a5a68fb8606e4fbf368d8984cae16bc593` | runtime pid file（无证据价值） |
| `wp-d-pc/vite.pid` | 7 | `53f74a03b46e8c9fd2f2e982354b32459a432e187136d403908983ac2140c55d` | runtime pid file（无证据价值） |
| `wp-d-pc/_admin.token` | 305 | `c357bb58ece356bb9ad24e3c04a39f79e88806ad7f4aecdd5a3fe4e17e528600` | raw token file（可由 login 响应重新获取），不公开 |
| `wp-e-isolation/express.pid` | 106 | `6c1fdab14be837b643f0eb16724247e7666774fe8711fb53c9e2324b3a7dc5ff` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-a-restart.pid` | 7 | `8aa9981e1322a1c563934b78ef520858acfeff25100adbafa47a1439532a6836` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-a-rollback.pid` | 7 | `48a9b7dc81edf13f40ac1e38d686c6d80ee6981eaae8815feac788e513081d95` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-a.pid` | 7 | `d25927efb3883ddc3190cb5732cdc37e247bd3f57e3decc0b9013c4bc0236968` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-b.pid` | 7 | `2ac55b9d3c33f897e0db1b95fdf8b76a8bdc0688e3fe7f21a68e4900d3003bfd` | runtime pid file（无证据价值） |
| `wp-f-gates/app/release-badport.pid` | 7 | `d42e1d8c78fdc8e357aa2f16670f914c3540fc012e31ee52375ada774dc90376` | runtime pid file（无证据价值） |
| `wp-f-gates/db/test_hse_sprint12_gate.dump` | 1053812 | `88db0042722407492b8aa3d0cc4380aa2255929a024c4e92b7eb23820667080a` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `wp-f-gates/fp/fp-baseline.dump` | 65829 | `bbdb60bb616cd6cf3bc21bf3313c8d44143d1550982093e957973fdcbc0585c6` | binary pg_dump of isolated synthetic DB（含测试库用户口令哈希），不公开；本地证据目录保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/api/client.ts` | 6433 | `927931f6c3cc5dae543dcb898bf09a7359f0ae9104c795998898b1d7924c8700` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/api/mobileV1.ts` | 9639 | `42bf96d8e72b418becb242e1c25ebafca0884edd332175e8f404ce31834cc105` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/app.json` | 1754 | `0e51047631e79d734d8b107e34d0f5a8854e0635619bd7409e64966dd9bbf8e3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/app.less` | 3635 | `b810c1f232276d8353ce3b8253c200a03fed852942a72d4cfe9f963c3522638c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/app.ts` | 1257 | `c3e083271a4bdfb4a54cefb3abb14ada5d15a582b0b34631ac35200cd9b602ec` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/navigation-bar/navigation-bar.json` | 84 | `2be1cb9eb70895d73e1ad895b109238087c8bf90c35fbe6aad163680c51af520` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/navigation-bar/navigation-bar.less` | 3776 | `75b85e478f4a74b9a7a5ce182fc8caba1c556625111589398a2ccac7fcbdd83f` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/navigation-bar/navigation-bar.ts` | 2320 | `e278008de4bc86d9cd8325d4f36f97eb24662ad5f0ae08bab7e89b32e39f140a` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/navigation-bar/navigation-bar.wxml` | 2171 | `f82440c26fe41c65c01e94de034436b770b396a5bd4d00d01f3fa4d05c31d966` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/photo-grid/photo-grid.json` | 60 | `dcd04eaf580f07ff886e476c2e6c786be20f8334b99247ef5afc64b7947b295d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/photo-grid/photo-grid.less` | 931 | `248dfcfc0197a715294a257b075bef0f4d7354791490942b04b9fd695cd60160` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/photo-grid/photo-grid.ts` | 2613 | `f9d19f0924afa59aec2605d495d877955b17fbb7e1be0e511e9972fcd3867c61` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/components/photo-grid/photo-grid.wxml` | 588 | `f8c8fc94ebeec6aed1c87c0359a52d8de61121a17f054a992224f0a130525f26` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/check/check.json` | 134 | `4adc5607ffbff00fede269675ddf54781e97d02658cdceb2acf851737838eaf5` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/check/check.less` | 2855 | `9cd27cb818716266865444647cacf83ad271a9081d8aa4ee0fa0162b54ec3153` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/check/check.ts` | 4702 | `f7ba17e9043f6e8889bfbbe2b687d1aa249f0d040fcb95bbaffad58f78b7211b` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/check/check.wxml` | 2636 | `6c2ba140fbaba93abaae0e08a1409a3ccc98113349d227c57d41df906b49e16d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/confirm/confirm.json` | 47 | `182170fddd788a8010367a5ae1b68a4f7b21fd6f57e176d7a3b57289c1c0a9f0` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/confirm/confirm.less` | 1599 | `9016db23a58a6b8f7a2e7ebe67c52caaab2cc828834b8abd783a7f4bd37ad606` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/confirm/confirm.ts` | 3436 | `6fcf51b7a1391adc381500b6f8dc54fb0a14307b9a3377be8fe2a0569b3ad5e6` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/confirm/confirm.wxml` | 1168 | `f660d16f12dc7876da0b3e0bee5d0e64ccdc605ef473c6246b017ee9aa58ad3b` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/detail/detail.json` | 134 | `67be35c518cb88313cb286ae803577dcf28ad8ecd9c93f46bb011db09abd1ecf` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/detail/detail.less` | 730 | `29b94cf8e13f5411f545c7cb898a50b69f1c6cadeeb2921dcf822e8a171cfb30` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/detail/detail.ts` | 4655 | `e55d83d9ed1cd03a1d9b6bd45d68d2c3af4cc1e8be5f47578847bae718f34210` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/detail/detail.wxml` | 4346 | `ba00b96fa7337d2311f0052fa2e1e3196f3d490b11a53ee7f7b264d0672e024d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/done/done.json` | 41 | `1dbbd66f97442ddd099ffe0536bbac1c3044b1afbe0946b3a6b75dd46b3054c1` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/done/done.less` | 1064 | `4c95445f894bc87337f53cd2ae5c5584817f268b6fe8ce8e5cc09c66fe2e7a02` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/done/done.ts` | 518 | `6c73741b6b4fca3575eebf0e0df93a3049a8f0c7f0cefa350cb5f01eaa431b85` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/done/done.wxml` | 430 | `9a1ab42d727633103186d3c0fe26e80f05703409550e1b8446932bf708a84801` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/assign/assign.json` | 47 | `1e929234e6a4c36302b07525ef1c292a8a60bcb0f494b61c68670b2f345b7311` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/assign/assign.less` | 924 | `d86a642c840fe71420adf4a36057c75b52c4a968f0ae4cb248b01f72a27fc3cd` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/assign/assign.ts` | 4279 | `95083668f89c0297f971468ff532f1d3e8a2c48ac74c0c3552174a3eaab17d8e` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/assign/assign.wxml` | 2322 | `f9500185b10618097d382fcf8d983fe90410f5ec3b6171e3155dae90e3fe6ee8` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/detail/detail.json` | 47 | `44637a51e6c83972d8433fd5ff021ebc543e0874c5718125ca243b5d1b4e446b` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/detail/detail.less` | 1594 | `73ab2bb291dfbaf5c166686044f7a7b382439e8c752f7a6cf9240c58dd0f5495` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/detail/detail.ts` | 4882 | `f82137a31462b8c2123cd8450f1136e400a49ad1af20fd31448105aa1f76d556` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/detail/detail.wxml` | 6616 | `55e289629e8043be106aa2927a4f56afec53889cb9de82efa0d5d7f827b522bf` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/form/form.json` | 137 | `aab7dd97d75a5278fa468d6541c3482289b7c6a9e8469ef905f46345914d70fc` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/form/form.less` | 1356 | `1f1d8e24ab6fc377ec29eda848a4b74800c8ce726e483c7007fdf6c24fb9e6d5` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/form/form.ts` | 6900 | `44eba529c6d8758c1c72b39be3788e35c8a3de66f21c73b35a0568d5c2da1587` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/form/form.wxml` | 5992 | `7447523797de693573fa0ea62d2e8e042174e2272701b00103822e0394a615f3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/list/list.json` | 80 | `86dd33ffe15519b4bc4372bbbdf7945c24665f5745f9fec02bca797fec59e051` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/list/list.less` | 1224 | `acfde09319b885f6b24534a8416181b02dae4e814fe50958b7bfde1547f10a97` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/list/list.ts` | 3436 | `90934ca44eb64e631527af686cdfd1e11955e339bffd5fee666b8a9eaa47ca33` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/list/list.wxml` | 1808 | `64d9f867889d57acae65bb731390b50e5db46b5e4df0f6570aecc992bf4d41be` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/rectify/rectify.json` | 137 | `be0a4e7825087c5587ab971757e4317f539d24faf4972d474a1016a75561a9db` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/rectify/rectify.less` | 367 | `a8e740f70f92a7557e24a5574728489a0a402d43f02ba57df4c9580d38a19361` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/rectify/rectify.ts` | 2453 | `a03c7f806ba203d743d083d79cad2071fa7d3be75cf1a209e204095fd018494b` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/rectify/rectify.wxml` | 1683 | `d30d50c368b70e48ae073135d62e3ba17a51bf5484725016e1fac68da4cd79b1` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/review/review.json` | 80 | `aaf4e3762103abdfd0d2e5284d393bb7a6978fff388d8f5bbce3f7ac924ab26d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/review/review.less` | 1053 | `5bc141d975b2ff68724c5f3414b0476212856bf89a79da8da072bb5d185626b9` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/review/review.ts` | 3125 | `55853dc8331888975fcb3536eb1ee3e3d53a5a82ae5be554df86bb4131b0c5c6` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/review/review.wxml` | 1541 | `fec903041565ac96ebef071e26755ef82a76ac92b1ffca4259724a298daab7b5` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/todos/todos.json` | 86 | `6f03654035849ff10668ebd3e24bb19efe12e302ff838e0c572ee43ae2cadb6d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/todos/todos.less` | 982 | `f9e93ac3132d0dadf94ca15672839dcb8ac0f13de43506089388ed7967c693d1` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/todos/todos.ts` | 3374 | `e42f4aa757fd3a1e9f922d772f07b8c270e8695a28d8fd4a50b2ca0205bb65e2` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/hazard/todos/todos.wxml` | 1461 | `ed4375e951888d7238112f109805e5acd185ab7c221908cfa083f07a70dbd1bd` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/home/home.json` | 116 | `9210b8b80be19e9422c2671c1d8f19ec250b2656dbd236640186cb42cec41f6d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/home/home.less` | 3145 | `7dae7cd6e93b92db6520de6564dd92a89bd37d48a0fd7b884f73b745d0a84688` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/home/home.ts` | 7341 | `f1ad8638ff748e1f2e45ab55eaebd593e217537f9a615dce16fc8b0c158b168c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/home/home.wxml` | 2579 | `87687f0e1f56ac408a682609dac3b8960aef895d7f2bab91e05b97ed057d044c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/login/login.json` | 41 | `69cf61be268a97eda90c5df0cd1b5f0105551c11d36827eba8316fdf08fd7cf8` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/login/login.less` | 1444 | `60a8623a92c7727b5cded0200a235329493f898ebcdc3998a4212a44054b7a3a` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/login/login.ts` | 5017 | `6348205a86137eab908b3c2d0e209b222c1db4a50585c283b3ee72add2817530` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/login/login.wxml` | 2115 | `88b1965580a3762c615a115e381c498ef66843045c9a235128faa49a861f8084` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/me/me.json` | 41 | `10e378eca9eb2b638533413015e9ccf7fd8aa0371c4ffbe5c162c3dea9d155df` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/me/me.less` | 1525 | `8fdf29a457fe53c54d20764a859bef34bd1f7bc4a557ee847ce6af8cc8458830` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/me/me.ts` | 3760 | `ef862c45ae4c505e290b0eaa43090cba05358c6e198a2d3bf203bcdf538dcdae` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/me/me.wxml` | 2202 | `a77b8878da0795648284ea368c43be40b815ed7a4d64285d45c05ab1f868d9a7` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/noperm/noperm.json` | 44 | `96c6c96d18d47f2c22150855e6dfcca09d3685a8e2620ee022789195365a8ddc` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/noperm/noperm.less` | 920 | `78ffd27e2bbc3f87c9ef5edccb5224b465ac1bcfa3af57d99aeaf692f6a77640` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/noperm/noperm.ts` | 706 | `d9c0316200c8bc9d8ea61ad2c3b56eaa08cddf2744290f43978b2c92f6acde0c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/noperm/noperm.wxml` | 277 | `a62cdc782668ba0160030bca9ff6f0f957cd68681650d77209898030bfd154da` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/password/password.json` | 47 | `1a966719d179413361cb0fcaaad3902497867d0f5a026173b6394ca7e210b2a3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/password/password.less` | 414 | `ce0c712cdc6f19b3b1a0fb551f75ff22ab7645e263b93d23a580022211d50e58` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/password/password.ts` | 2156 | `a154daf518a6660dfd6f011487d6ffbba770c2011e85a39527c7a5b4eea13b3d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/password/password.wxml` | 1101 | `e762399c6f704ed6c1abde9607e7880f6fb0ed48ae48059d62bee85199226b5e` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/person/person.json` | 47 | `4446f5428c7c5b1ed511c5b7a849b779377da3de176feb91740445ef2abbc2ba` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/person/person.less` | 1739 | `68aff06e3c136620f487f33fd5300f42c863455db53319f9d011ff00a4b7d4ca` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/person/person.ts` | 6444 | `259a98d81d412a7e8ebc43e2412806574946a89deb6908043cb155736739e5ae` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/person/person.wxml` | 3027 | `dfb4c03bf8046db131d686fcf0e3a1c86d6f33d94dfbc41bad12317f425affa6` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/records/records.json` | 111 | `e18acd6280f24a26bb95d0876e4839b7405c2c0b4e0c503ee6e3bfb52bd8ec88` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/records/records.less` | 1607 | `132b06cff7e69a0f910f7901b41136c0a7df57f0e611a0276c023111a9f29d4c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/records/records.ts` | 7810 | `2909ead7614296588c5e718b9f1641dec25ef1437369cb8f81d972f7dcae7542` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/records/records.wxml` | 1299 | `9aa97fe04a074efeb1d54a5284361db975d057b905e32bd802fe8fda78f3defd` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/rectify/rectify.json` | 128 | `b0e05db7b09122752b135ae9e5a3e4fba371358e95f51648f740d28d32fe43f3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/rectify/rectify.less` | 1483 | `ad509d12f36aff6f1c3b7d1fb674c0a01333c02f9d2348cab8c23f233f77879b` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/rectify/rectify.ts` | 4215 | `e9382f48ce6e763ecb1985b866b3b656a667d40b6ea1145634f6b67da7a7986a` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/rectify/rectify.wxml` | 1526 | `cff8db4a9ac101abbcd2637a97884f9b17924a0b9e84081a34736ec4f9b30850` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/stat/stat.json` | 107 | `2efe5dd82ce90d465f97456267882770327581229525ce63397cf6e63374d773` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/stat/stat.less` | 1209 | `fa6ec9d14329de5c90890a8c72e0ce8d0f54cf6064dde043eb75325be1b050e2` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/stat/stat.ts` | 5409 | `52497e7117f2ec42228c228ed9fbfc8464d7048456f2c40244a0de601851ae8a` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/stat/stat.wxml` | 901 | `f005dc4f8b9980d6e14b3f99867d92813e5adc39a524ed93971ed24126dec268` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/admins/admins.json` | 53 | `69a2f27fbbd01395c778e34d4fcd70b60b11440a03cf7d603faaa400d03925fe` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/admins/admins.less` | 1244 | `696de5aa4b529e84ab3dcb06e5d2d26a5ee575a38b059b8a53bf29f999c20691` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/admins/admins.ts` | 4073 | `671e57678d1dc3497633ea493d53cef37308ad49a2003dcf20b6b106e4a8acda` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/admins/admins.wxml` | 2337 | `4d1f04955260113e50cd5c1a1f72a86d78f3da0f807684059cf5325178a8df19` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/detail/detail.json` | 47 | `3fdede2da7f36cbf651867230637ec7e26151889a3fa7d09465720813dee649d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/detail/detail.less` | 1509 | `7b5c61b93bdd3c0f4f03031f22e7eb65811185139050a6ac4fd0e016e694327c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/detail/detail.ts` | 7656 | `e8f3f1f6e6b95b7dc0d5ccc67bfae35e14d13a9c2e96dc314dc13578593e6e3c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/detail/detail.wxml` | 6286 | `b797c1db85dd7620ae8a06aa3a79b02149846b96946436ffef5321fa6fe13804` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/form/form.json` | 143 | `bec87a0f0fd38aac0950a16b7493a2871ba5afbf78f22828704b46e225b7882c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/form/form.less` | 1442 | `2a21590578465005e6a7189da496d7992bfcf8099f98d0cd2f0954837e364d55` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/form/form.ts` | 12396 | `d6c6313dca91852e5981fa6ec29ca9aca7f837043ec7215b48adee780062ebc3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/form/form.wxml` | 6797 | `e2e606f4f6941685aec8d94405d5d8496e385e32f4351e90feaf0576f7279a1e` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/home/home.json` | 47 | `be155767873c23d21ea17a0ccff0cf32f4c76572727a488e068346226f410a01` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/home/home.less` | 2708 | `e909c10a82a00efb10eb8b2522ecd44760f44a9ac05869f196d9eb034e86dd6d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/home/home.ts` | 6958 | `8eabd5c006ea4f6545b2fa8d457c9a077e59fefd4d75d55c2dd5c50ea0ff3745` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/home/home.wxml` | 7531 | `09230d23efc15c1541bc977b70f23a8ac4e2b1fafc0bcf3ea2f45a009d227a45` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/inspect/inspect.json` | 140 | `a97f89703c633b62e052b234475f289838845396e4cdd5a2cb88af66c7600c98` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/inspect/inspect.less` | 1862 | `bca96c02f2e78874eb12c7154c7f4b1cd89c4eb3f22016f5ae5689463bbaa84d` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/inspect/inspect.ts` | 7299 | `77c46ab0b55be5f386d943dbe2f1d647231d5aeb690094486a2fcf9b6cb30963` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/inspect/inspect.wxml` | 4201 | `b8f8f1dbe9b567daf9f909e7e2022ac2573d867d3c080ec38e148c5347c1277c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/list/list.json` | 47 | `54d4e80c4f496417d6783708ad32fc7fced1f4579ea860c409922bf690feb73e` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/list/list.less` | 2208 | `cafe9174bb570965b15d905815694522a775aac093d7781ce7f392bf677daa95` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/list/list.ts` | 6192 | `b9606093824ee6eb36005f86b4de3d549a21de6a2f6e0906a6b04952981d4dca` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/list/list.wxml` | 2803 | `4ca406cb94dedc57609c88db242af6e7d45e4bff3d6ba3e25dbccffb06ac79c4` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/onboard/onboard.json` | 146 | `562be823eeb425fde4e242d45c7ab444639392bf62db980632b3e990c7aa3805` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/onboard/onboard.less` | 1386 | `a7b1e8d246f79145c2edc7cac172d4c6d91ac384ff484e3d8f21dab74caae649` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/onboard/onboard.ts` | 6687 | `da3843ae9ca5b2cd0853f5c8193ca10fd6c279b0747e070cf261e7e4e22574df` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/onboard/onboard.wxml` | 3845 | `1b8909eee1c12a97043d3a7e1eeef2e407b9c3b3a9da7bf0626f4a97f3ebe84c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/todos/todos.json` | 47 | `7f2fda1fde66078b20531a57792fe9752862463790019a26299bfb26cd1b13a4` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/todos/todos.less` | 893 | `bf3eb9fd9706bf108265610e1b7b9aab69280b82933e939247e0e5021ce01ba6` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/todos/todos.ts` | 3468 | `3ac94404bf301de8d30b665eead23aeab0916cff96214c980cc0696f3e16a410` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/todos/todos.wxml` | 2711 | `c4c9ed76beb26913d38b77f8dd76d2b2a620e0ee28f153c84f95be053d1a9f05` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/towns/towns.json` | 50 | `0a51d6b8d6ce39d31fb63f7108a807c45f15b68f220e792ae9f390673e99cb8e` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/towns/towns.less` | 1624 | `fea571372b8b345a8c5bb09cd7696116da0385d6a8a2bd7d97a4c7438933e7eb` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/towns/towns.ts` | 3460 | `c7a8c3df369581ca49f0e303b71e5fad288a21d497b9b05238510106793ac655` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/towns/towns.wxml` | 2567 | `ae1f9b1d27264e93e74327e6cd9d28ec2c3c54536fd3dca039b9af7b58a271f8` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/training/training-util.ts` | 6386 | `6174bc1164401d55c7dbb21ee7dd01999f79a5888ed9315071b312b995948cde` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/vio/vio.json` | 53 | `b088c533188e611f35d8a9aaf05741268ec6597b606f889cd3a0ea01ab98abe4` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/vio/vio.less` | 835 | `0eb5f82c2b78dda625e510ae66be6e0625d90db365e84325433bd37cd225ad13` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/vio/vio.ts` | 1258 | `f87fc70ce71f13a4ab917c287353200d8f4b10c8b47401ec8339601fb0c2d6ca` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/pages/vio/vio.wxml` | 592 | `79299d80080e9f50958895803722c0536a62e7ee54cd470efe00735f0897e5bd` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/sitemap.json` | 191 | `2812d3c18f15b8cca2b70e3001514c315daaa1f888f60295d8d8a55d16a69faf` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/api.ts` | 4371 | `5b8bcac1696ee3af93c4b71da8c379360996e9c531b9f6467ff95847b12ff32b` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/checkDraft.ts` | 2025 | `fb2cbd0d482db2665b6c9a1054c5d29e906faff91218ab22bc339582327f0995` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/config.ts` | 11202 | `9da16a79ba26ab1bdebb3c83f45260b9038669b01c2b51061e45389bd81edf39` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/format.ts` | 1206 | `4f3fb642ff8e8716b0b27b21da1cd88014f2c9c121f9cca0794385d0c3679840` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/idempotency.ts` | 1957 | `933a87278cd6deb9a290f1d855850d4b3ad5c937c7e963936d0f5ff371d0df12` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/pendingRectify.ts` | 926 | `66ccaf14496931adec4d375769ad1240e0bd62248f84868a4782f612ef9c4f1c` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/request.ts` | 17404 | `64050929d62fa7e4e56b4138c3920d27f28441b672937bf59c93d6b5c4e3e5b8` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/session.ts` | 6536 | `f7c32848dc46f34876ff765943af5dcf81cbd87310494c841dc4edb369bcf5b7` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/miniprogram/utils/util.ts` | 474 | `fd063ec529692e4b5cb8a33ebb6c0e1dfd5968a4d1d4630883d59e61d87c7da1` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/package.json` | 256 | `f992eb7bdeea84110a1702dbba2db7faf2dff7ac5d655d63e527aab0757487db` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/project.config.json` | 1214 | `fa675c6ddb19b74c55286ecd266288defccb1a98d6df506b52d7adde4ca0a199` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/project.private.config.json` | 582 | `98ebadddd51e7d659d430d6974bf3757e10f2a455e7a99a96ab04d7b10ed906a` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/spec/spec.md` | 14192 | `4fc703d5f0bce5b5adcaafe00d062493114c3077fcdc72eeab1d63d719bb9312` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/spec/tasks.md` | 4777 | `cd39994ed627e05d422e7863d601b8445c285f887a697ee83d211e647bbfa1fc` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/tsconfig.json` | 654 | `2a1a0dba9959fc442182c5aef4884e8f649b3a8ffcb7cd23ca6eaed5ca3fa0d3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/index.d.ts` | 204 | `b488b11cf312d013763fdc7da30c0b8ddfe26b50dcf02e9d818da46a90754891` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/index.d.ts` | 41 | `84cf183ef256e672127308875b5c47e79a544752a855fbf4f19658ce196243ce` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/index.d.ts` | 3293 | `5934df24e10285fdce38731a127deaad6d477acfc7e39947effc7df9f53d726b` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/lib.wx.api.d.ts` | 874892 | `1e96216e54bac86ddd06a761d99c43c69cf43ebfa513b46e4ef4a2205bd107c3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/lib.wx.app.d.ts` | 10718 | `37403248ffac07379263b7f3ce8daaf6c336b792f83fc3557bebacaf89d68a51` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/lib.wx.behavior.d.ts` | 3200 | `3b194d93756cb1c1262ccc903629490500476ba548a3ab0d3037b5c11d32e984` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/lib.wx.cloud.d.ts` | 27902 | `b06d8c320442d2883b055457013670a189b80262d1c4a697f7094f273d49a3fa` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/lib.wx.component.d.ts` | 29644 | `69f03400036499a42d21d4a1137009089c74f9c8083f4d598845277fdc376b20` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/lib.wx.event.d.ts` | 42963 | `d0ea9ee70afd9e01c4153ef18c2d76aec2eb95a24d786aeaa1cb432f1261d207` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |
| `wp-g-miniprogram/mp-preview/typings/types/wx/lib.wx.page.d.ts` | 10838 | `5464e3d66e9c4a21f371a40ac4fd3618c00b7589798835cc43a7b8d1323053b3` | 仓库 miniprogram/ 源码副本（供微信开发者工具预览），非独立证据，不纳入公开包；本地保留 |

## 3. 其余扫描结果

- 除上表文件外，未发现其他 JWT、凭据赋值、私钥或云凭据。
- `logs/`、`deliverables/` 文档中无 JWT/密钥模式命中；文档中出现的 `admin/admin123` 等为隔离库合成测试账号（Sprint-10 dump 内经 bcrypt 存储），非生产账号。
- 本包不含任何生产数据库导出、生产 `.env`、生产密钥、生产业务数据；全部证据来自隔离 PG `127.0.0.1:55432` 与隔离 Express 端口 15821–15826。
