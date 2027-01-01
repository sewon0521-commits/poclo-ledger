// 화면 갈래. 왼쪽 좁은 띠에서 큰 갈래를 고르고, 옆 패널에서 화면을 고른다.
// 큰 갈래 — 홈 / 보고 / CS 관리 / 일 / 돈 / 촬영 / 콘텐츠. ('사람'은 9/23 세원 요청으로 뺐다 — 쓸 일이 없어서)
// 11/30 세원 "CS관리 창 카테고리로 빼줘. 보고랑 일 사이로." → 일 갈래 안에 있던 CS 관리를 큰 갈래로(화면 키 cs 그대로)
import {
  Home,
  Truck,
  ListChecks,
  ListOrdered,
  NotebookPen,
  Wallet,
  Palette,
  Store,
  BookOpen,
  Scale,
  TrendingUp,
  Clock,
  Clapperboard,
  GalleryHorizontal,
  Radar,
  Camera,
  Images,
  Layers,
  ClipboardList,
  Repeat,
  FileCheck,
  FileSpreadsheet,
  Music,
  CalendarDays,
  Newspaper,
  ScanSearch,
  Trophy,
  FileSignature,
  CalendarCheck,
  SquareKanban,
  Users,
  CircleDashed,
  Boxes,
  Landmark,
  LayoutDashboard,
  ChartColumn,
  HandCoins,
  SlidersHorizontal,
  Headset,
  CheckCheck,
  Star,
} from "lucide-react";

export const SECTIONS = [
  {
    key: "home",
    label: "홈",
    icon: Home,
    groups: [
      {
        group: "기본",
        items: [
          { key: "home", label: "홈", icon: Home },
          // 12/23 세원 "컨펌 한 화면은 어디에 만드는거야? erp? ㅇㅇ 진행해줘바바" — 다른 창들이 만든 사진·영상·질문을 카드로 보고 OK/고칠 말만 (components/ConfirmPage.jsx)
          //   폰은 메뉴를 열면 바로 보이게 홈 갈래에 둔다. 안 본 카드 수가 메뉴에 붙는다(Sidebar counts)
          { key: "confirm", label: "오늘 볼 것", icon: CheckCheck },
        ],
      },
    ],
  },
  {
    // 10/19 세원: "쇼만마 커리큘럼은 그대로, 우리 쇼핑몰로 채우고 UI 는 우리 것. 보고는 ERP 안에" (위키 topics/보고-체계-설계.md)
    key: "report",
    label: "보고",
    icon: Newspaper,
    groups: [
      {
        group: "기본",
        items: [
          { key: "reports", label: "매일 보고", icon: Newspaper },
          { key: "tracker", label: "사입 트래커", icon: ScanSearch },
          // 10/22 세원 "제니어리랑 경쟁사들 이벤트도 계속 모니터링 — 누가 언제 뭘하는지" (poclo-cafe24/mall_events.py)
          // 10/24 세원: "경쟁몰 이벤트는 내가 물어볼 때만 판단해 줘, 모으는 거 없애" → 메뉴에서 뺌(화면·poclo-cafe24/mall_events.py 는 남김 — 물어보면 한 번 돌려서 판단)
          // { key: "mallEvents", label: "경쟁몰 이벤트", icon: BadgePercent }, (되살릴 땐 lucide BadgePercent 가져오기)
          // 10/19 밤 세원 "가나다라 다 만들어줘" — 소재 성적표(가·다) · 콘텐츠 트래커(나·라)
          { key: "creatives", label: "소재 성적표", icon: Trophy },
          { key: "contentTracker", label: "콘텐츠 트래커", icon: Clapperboard },
        ],
      },
    ],
  },
  {
    // 11/30 세원 "CS관리 창 카테고리로 빼줘. 보고랑 일 사이로."
    key: "cs",
    label: "CS 관리",
    icon: Headset,
    groups: [{ group: "기본", items: [{ key: "cs", label: "CS 관리", icon: Headset }] }],
  },
  {
    key: "work",
    label: "일",
    icon: ListChecks,
    groups: [
      {
        group: "기본",
        items: [
          { key: "journal", label: "업무일지", icon: NotebookPen },
          // 10/31 세원: "재고가 넥스트팩과 사무실 렉 두 곳에 나뉘어 한눈에 안 보인다" (components/StockPage.jsx). 11/1 세원: "일로 옮겨야 할 듯, 업무일지 밑으로" (처음엔 촬영 › 신상 관리 옆)
          { key: "stock", label: "재고", icon: Boxes },
          // 11/12 세원 "요런 식으로 제작 가능? erp 일 칸에" — 쇼핑몰 주문이 창고에서 어디까지 갔는지 (components/OrdersPage.jsx, 자료 poclo-cafe24/orders_track.py)
          { key: "orders", label: "주문내역", icon: Truck },
          // 10/6 세원: "넥스트팩 발주 변환기를 ERP 에 넣고 단가 칸에 단가를 넣어 줘" → 이지어드민 발주 → SO+ 붙여넣기. "일 카테고리로"
          { key: "soOrder", label: "SO+ 발주 변환", icon: FileSpreadsheet },
          // 11/17 밤 세원 "미송 + 리드타임 계산기 … 팔리는 거 보고 다시 잡으면 되지" (components/OrderCalcPage.jsx, lib/orderCalc.js)
          // 12/14 세원 "발주 계산기도 뭐 안봐서 그냥 숨겨주고 … 이건 지금 별로 확 안와닿아서 걍 싹다 갈아엎는게 나을듯?" → 숨김(화면은 남김, 미송 계산기로 다시 짤 때까지)
          // { key: "orderCalc", label: "발주 계산기", icon: Calculator }, (되살릴 땐 lucide Calculator 가져오기)
          // 10/17 세원: "재구매 쿠폰·이벤트를 배너로 알리는 계획을 짜는 틀 — 이벤트 캘린더"
          // 11/25 세원 "마케팅 캘린더 — 이벤트 캘린더랑 합치는 게 맞아 보여" → 이름만 바꾸고 화면 키(events)는 그대로 (lib/mktCalendar.js)
          { key: "events", label: "마케팅 캘린더", icon: CalendarDays },
          // 11/8 세원: "포클로 물류 업무 메뉴얼 노션 참고해서 erp에 하나 만들어 줘 나중에 쓰게. 노션 구독 해지하려고" (components/ManualPage.jsx)
          // 12/14 세원 "메뉴얼은 진짜 나중에 진행할거고 그때 맞출까? 숨겨줘." → 숨김(화면·자료는 남김)
          // { key: "manual", label: "매뉴얼", icon: BookMarked }, (되살릴 땐 lucide BookMarked 가져오기)
          // 10/13 세원: CS 자동화 영상·PDF — "포클로 일 칸에 CS 관리를 할 수 있는 칸"
          // 10/16 세원: "카톡·톡톡 같은 걸 못 읽으면 그냥 안 하는 게 낫다" → 메뉴에서 숨김(화면·코드는 남김, 다시 쓰려면 이 줄 주석만 풀면 됨)
          // 11/10 세원 "cs는 그냥 일단 진행해줘 — 너가 답변 만들어 놓고 내가 확인·수정, 버튼 하나 누르면 쫙 보내게" → 다시 켬(반자동 CS 초안함)
          // 11/30 세원 "CS관리 창 카테고리로 빼줘. 보고랑 일 사이로." → 큰 갈래 'CS 관리'로 옮김(위)
          // 11/10 세원 "네이버페이도 묶어서 배송지연 메시지 발송 카테고리" — 네이버페이 발송지연 처리 + 카페24 배송지연 문자 (components/DelayPage.jsx)
          // 11/11 세원 "합쳐줘" → CS 관리 '먼저 연락' 탭으로 들어감 · "배송지연 칸도 그대로인데??" → 메뉴에서 뺌(주소 #delay 로 오면 App 이 CS 관리 먼저 연락 탭으로 연다)
        ],
      },
      {
        // 10/28 세원: "모델 계약서 일 칸으로 옮겨 주고 거기서 파트타이머 관리도 — 프리랜서 시급 관리, 계좌는 모델 계약서에서, 시급·3.3% 다 반영"
        group: "사람",
        items: [
          { key: "parttime", label: "파트타이머 관리", icon: Users },
          // 10/25 세원: "모바일로 계약서 진행할 수 있게" — 모델이 폰으로 읽고 서명(components/ContractPage.jsx · SignPage.jsx). 10/28 촬영 갈래 → 일 갈래로
          { key: "contracts", label: "모델 계약서", icon: FileSignature },
        ],
      },
    ],
  },
  {
    key: "money",
    label: "돈",
    icon: Wallet,
    groups: [
      {
        group: "매출",
        items: [
          { key: "sales", label: "포클로 매출 장부", icon: TrendingUp },
          { key: "pnl", label: "손익", icon: Scale },
          // 11/9 세원: 쇼필공 강의 "터질 때 광고비를 많이 써야 — ROAS 는 떨어져도 남는 순수익은 커진다" 맞는지 확인 + ERP 로 (components/AdScalePage.jsx)
          // 12/14 세원 "광고 증액 판단 이거 잘 안보고 있긴해 … 걍 숨겨도 될듯. 판매가 계산기도 마찬가지 — 상품 등록할 때 거기서 적어서" → 둘 다 숨김(화면은 남김, 판매가는 신상 관리 상품 창에서)
          // { key: "adScale", label: "광고 증액 판단", icon: Gauge },
          // { key: "pricing", label: "판매가 계산기", icon: Calculator }, (되살릴 땐 lucide Gauge·Calculator 가져오기)
        ],
      },
      {
        group: "매입",
        items: [
          { key: "ledger", label: "포클로 매입 장부", icon: BookOpen },
          { key: "pending", label: "미송 · 매입금", icon: Clock },
          { key: "vendors", label: "거래처", icon: Store },
        ],
      },
      {
        group: "정산·세무",
        items: [
          // 10/2 세원: "오토장끼 참고해서 계산서 발행 요청, 확인 란" — 달마다 계산서 요청·부가세 후입금 송금
          // 11/8 세원: "카페24 페이먼츠, 네이버페이(주문형·결제형), 카카오 정산주기 계산 — 돈이 언제 들어오고 언제 도는지 정확하게" (components/SettlePage.jsx)
          { key: "settle", label: "정산 달력", icon: CalendarDays },
          { key: "invoiceReq", label: "계산서 발행 요청·확인", icon: FileCheck },
          // 12/14 세원 "세금계산서 대조는 하나로 합쳐줘. 계산서 발행 요청, 확인만 쓰고 있기는해" → 계산서 발행 요청·확인 안 세 번째 탭으로(화면 키 invoice 는 남김)
          // { key: "invoice", label: "세금계산서 대조", icon: Scale },
        ],
      },
      // 10/1 세원: "어떤 사이트를 구독하고 있고 어디서 금액이 나가는지 한 번에"
      { group: "지출", items: [{ key: "subs", label: "구독 · 고정 지출", icon: Repeat }] },
      // 10/15 세원: "그랜터처럼 통장·카드 내역을 모아 자동 분류하고 손익을 보는 메뉴", 11/1 엑셀 방식 확정 (components/FinancePage.jsx)
      // 11/1 세원: "그랜터 사이트, 후기들 보고 최대한 비슷하게. UI 는 포클로 ERP 에 잘 융화시켜서" — 그랜터 왼쪽 메뉴처럼 화면을 나눴다
      {
        group: "재무 비서",
        items: [
          { key: "finance", label: "대시보드", icon: LayoutDashboard },
          { key: "financeTx", label: "거래내역 분류", icon: Landmark },
          { key: "financePnl", label: "분석", icon: ChartColumn },
          { key: "financeSales", label: "매출·정산", icon: HandCoins },
          { key: "financeDaily", label: "자금일보", icon: CalendarCheck },
          { key: "financeRules", label: "규칙·파일", icon: SlidersHorizontal },
        ],
      },
    ],
  },
  {
    // 촬영 (9/30 세원: "왼쪽 띠에 촬영 갈래") — 동대문클릭처럼 상품 블록 → 코디, 그리고 착용샷 참고 사진
    key: "shoot",
    label: "촬영",
    icon: Camera,
    groups: [
      {
        group: "기본",
        items: [
          { key: "shoot", label: "신상 관리", icon: Camera },
          // 10/29 세원: "신상 관리에서 상품, 코디 창 나누기로 보고 싶은데" — 코디를 따로 열 수 있게(같은 화면은 두 칸에 못 열어서) → "신상 관리에서 코디 없애 줘"(신상 관리 = 상품만)
          { key: "shootCodis", label: "코디", icon: Layers },
          { key: "shootRefs", label: "촬영 레퍼런스", icon: Images },
          // 10/4 세원: "코디 촬영 관리란 — 찍을 컷·영상, 쇼핑몰별 베스트컷, 날씨, 쇼만마 코디"
          // 10/12 세원: "스튜디오가 생겨 수시로 촬영하니까 코디 촬영 관리 → 소싱 관리"
          { key: "shootPlan", label: "소싱 관리", icon: ClipboardList },
          // 10/25 세원: "소싱 관리랑 촬영 관리랑 따로 · 모델은 촬영 관리만" → 촬영일마다 코디·스타일링·시간·장소, 모델에게는 촬영 시트 링크(components/ShootDays.jsx)
          { key: "shootDays", label: "촬영 관리", icon: CalendarCheck },
          // 12/21 세원(02시): "블럭으로 움직일 수 있게 만들어봐봐 아니면 ERP에 보드 만들어" → 코디를 드랍 날짜(일·월·화) 칸 사이로 끌어 옮기는 보드(components/DropBoard.jsx)
          { key: "shootDrop", label: "드랍 보드", icon: SquareKanban },
          // 2027-01-01 세원 "혹시 사진 셀렉하는거 폰에서도 가능하게 할 수 있나??" — 촬영 원본을 폰에서 넘겨 보며 별로 고르고 A컷 폴더로 (components/PhotoPickPage.jsx, 사무실 PC poclo-cafe24/photo_sync.py)
          { key: "photoPick", label: "사진 셀렉", icon: Star },
          // 2027-01-02 세원 "사진 순서 erp에서 정할 수 있게 만들어 줄래?" — 상세 사진 순서·뺄 사진·썸네일을 정해 상품 폴더에 (components/PhotoSortPage.jsx)
          { key: "photoSort", label: "사진 순서", icon: ListOrdered },
          // 11/1 세원: "모델들한테 보낼 사진 레퍼런스랑 영상 레퍼런스 모아서 보내 주고 싶어, 모델 기본 가이드 외에" (components/ModelRefsPage.jsx)
          // 12/14 세원 "모델 레퍼런스 … 하나로 합쳐줘" → 촬영 관리 안 세 번째 탭 '모델 레퍼런스'로(모델에게 보내는 시트·링크끼리, 화면 키는 남김)
          // { key: "shootModelRefs", label: "모델 레퍼런스", icon: FolderHeart },
        ],
      },
    ],
  },
  {
    key: "content",
    label: "콘텐츠",
    icon: Palette,
    groups: [
      {
        group: "기본",
        items: [
          { key: "reels", label: "릴스 기획", icon: Clapperboard },
          { key: "carousel", label: "캐러셀 기획", icon: GalleryHorizontal },
          // 10/30 세원: "경쟁사들 스토리 캡쳐 넣는 란 — 캐러셀 기획 밑에, 경쟁사별로, 날짜별로. 멘트나 포즈 참고할 때"
          { key: "stories", label: "경쟁사 스토리", icon: CircleDashed },
          { key: "accounts", label: "계정 아카이브", icon: Radar },
          // 10/6 세원: "저작권 없는 음악을 맨날 다운받고 지우고 — 저장하는 칸"
          { key: "music", label: "음악 보관함", icon: Music },
        ],
      },
    ],
  },
];

const PAGE_SECTION = Object.fromEntries(
  SECTIONS.flatMap((s) => s.groups.flatMap((g) => g.items.map((i) => [i.key, s.key]))),
);

export const sectionOf = (page) => PAGE_SECTION[page] || "home";

/** 그 갈래에서 처음 보여줄 화면 */
export const firstPageOf = (sectionKey) =>
  SECTIONS.find((s) => s.key === sectionKey)?.groups[0].items[0].key || "home";
