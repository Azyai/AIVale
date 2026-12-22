import type { AgentRoleKey } from '@/features/agent-platform/agents/role-presets'

import type { KnowledgeDocument } from './schemas'

export type KnowledgeExample = {
  role: AgentRoleKey
  title: string
  text: string
  hash: string
  questions: [string, string]
}

// These Markdown sources are also usable as standalone retrieval exercises.
// Match normalized source hashes so a renamed file still works and a namesake
// uploaded by the user never receives unrelated questions.
export const knowledgeExamples: KnowledgeExample[] = [
  {
    role: 'after-sales-specialist',
    title: '栖光商店 · 退货与运费',
    text: `## 退货条件
栖光商店的未拆封普通商品在签收后 7 天内可申请退货。定制品不适用这一规则。退货申请需要订单号和商品外包装照片，客服核对后发送退货地址。

## 寄回运费
因个人原因退货，寄回运费由买家承担。收到的商品与订单不符时，请先上传商品和面单照片，由客服核实后安排上门取件，商店承担运费。

## 退款进度
仓库签收退件后两个工作日内完成验收。验收通过后原路退款，具体到账时间取决于支付渠道。`,
    hash: '9c4cf687866c5de58480734951fc94f2575a5aac201606f7405ffc620780ca58',
    questions: [
      '签收第 5 天，普通商品未拆封，因个人原因退货谁承担寄回运费？',
      '收到的商品与订单不符时，需要上传哪些照片？',
    ],
  },
  {
    role: 'onboarding-guide',
    title: '云帆工作室 · 入职首日指南',
    text: `## 到岗报到
云帆工作室现场员工入职首日 09:30 到三楼前台领取工牌，由导师带领参观办公区。午餐前到二楼设备室核对电脑和配件清单。

## 远程报到
远程员工入职首日 10:00 参加线上见面会，会议邀请由导师在前一个工作日发出。如未收到邀请，请在当天 09:45 前联系入职协调员。远程员工无需到前台领工牌。

## 首周安排
所有新员工在周三 14:00 参加产品导览，周五下班前与导师确认首月学习计划，并在团队日历预约下次交流。`,
    hash: 'a9bf0c5b3b13dc2cc423ed552561ff3cbbcb6bce50017ddc0388810dfa9f0108',
    questions: [
      '远程员工入职首日几点参加线上见面会，谁发会议邀请？',
      '现场员工要到哪里领取工牌，什么时候去设备室？',
    ],
  },
  {
    role: 'product-support',
    title: '星笺 X2 · 标签机快速手册',
    text: `## 橙灯慢闪
星笺 X2 标签机橙灯慢闪表示缺纸。打开纸仓，装入配套的热敏纸，打印面朝上，将纸端伸出出纸口少许。合盖后按一次进纸键，指示灯恢复常亮后可继续打印。

## 版面偏移
连续打印时若标签内容偏离边缘，先核对应用内选择的纸张宽度，再在“打印设置”中执行“校准标签”，打印一张测试页。

## 反馈信息
若重新装纸后橙灯仍慢闪，请记录纸卷规格和指示灯状态，连同设备型号交给支持人员。`,
    hash: 'a7da2ec530537cee52071c03f8d060fc60736fdc333dfb70521f72f066da8a4c',
    questions: [
      '星笺 X2 橙灯慢闪表示什么？怎样正确装纸？',
      '标签内容偏离边缘时，应该先核对什么设置？',
    ],
  },
  {
    role: 'evidence-analyst',
    title: '桥南书屋 · 读者调研摘录',
    text: `## 周末到店访谈
桥南书屋在两个周六的下午访谈了 30 位到店读者。18 人希望延长周末营业时间，8 人希望增设自习位，4 人没有明确偏好。受访者均来自总店。

## 晚间借阅试点
分店在连续四个工作日延长营业一小时，新增借阅共 12 笔，其中 9 笔来自已注册会员。试点未记录人工成本，也未覆盖周末。

## 决策边界
下一次试点只能选择一家门店，最多持续两周。负责人要求单独统计新增到访、借阅与加班时数。`,
    hash: 'dc946453365ec56c56dd7af42abd15ee4432895fb7dc7efb61d02f089e3a1cd3',
    questions: [
      '周末到店访谈中有多少人希望延长营业时间？样本来自哪里？',
      '晚间借阅试点遗漏了哪些信息，能直接推断周末效果吗？',
    ],
  },
  {
    role: 'delivery-planner',
    title: '青浦展厅 · 开放日交付计划',
    text: `## 开放日里程碑
青浦展厅定于 6 月 20 日举办开放日。策展组在 6 月 10 日前锁定展项，制作组在 6 月 15 日前完成导览牌。展项未锁定时只能校对版式，不能下单印刷。

## 彩排与验收
运营组在 6 月 18 日组织全流程彩排。验收要求每件展品都有对应导览牌，入口和出口均有引导员，整条参观路线能在 40 分钟内走完。

## 备选方案
如导览牌在 6 月 16 日仍未到场，由运营组启用电子导览，制作组当日完成二维码桌牌。`,
    hash: '0f227a8f970e34c7dad142a64adf421902e967cad6d9a1a6b6860e8bea94572b',
    questions: [
      '开放日导览牌在 6 月 16 日仍未到场，由谁启用什么备选方案？',
      '彩排与验收安排在哪一天，参观路线的时间要求是多少？',
    ],
  },
  {
    role: 'story-editor',
    title: '《末班渡船》· 人物与线索簿',
    text: `## 人物知情范围
渡口售票员阿澄以为父亲已经卖掉旧渡船。修船师傅老乔知道船一直停在北岸，但答应父亲在潮水退去之前保密。

## 铜钥匙
第一集结尾，阿澄在票夹里发现一把刻着数字 17 的铜钥匙。第二集她误以为钥匙能开码头的寄存柜，却没有找到对应编号。

## 第三集揭晓
退潮后，老乔带阿澄走到北岸。铜钥匙打开的是旧渡船上第 17 号工具箱。工具箱里只有一本记录历年潮汐的航行日志。`,
    hash: '1c81d2d1e0facf334ef9a860a6483c3951097e5e806c75ec52b2336cd729674b',
    questions: [
      '铜钥匙在哪一集出现，最终打开的是什么？',
      '退潮之前，阿澄和老乔分别知道哪些关于旧渡船的信息？',
    ],
  },
]

export function examplesInLibrary(documents: KnowledgeDocument[] = []) {
  return knowledgeExamples.filter((example) =>
    documents.some(
      (document) =>
        document.status === 'ready' && document.content_hash === example.hash
    )
  )
}
