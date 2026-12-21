import { useMemo, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  Camera,
  Keyboard,
  Printer,
  RotateCcw,
  Search,
} from 'lucide-react';
import { ActiveView } from '../types/store';

interface GuideViewProps {
  onNavigate: (view: ActiveView) => void;
  onOpenHardwareModal: () => void;
  onOpenCameraScanner?: () => void;
  onOpenResetModal?: () => void;
}

type GuideCategory =
  | 'all'
  | 'start'
  | 'pos'
  | 'hardware'
  | 'inventory'
  | 'credit'
  | 'cashbook'
  | 'staff'
  | 'einvoice'
  | 'backup';

interface GuideSection {
  id: string;
  category: Exclude<GuideCategory, 'all'>;
  number: string;
  title: string;
  summary: string;
  steps: string[];
  tips: string[];
  actionLabel?: string;
  onAction?: () => void;
}

const SHORTCUTS = [
  { key: 'Ctrl+K', desc: 'Mở tìm nhanh sản phẩm, khách hàng, hoá đơn và chuyển phân hệ' },
  { key: 'F2', desc: 'Đưa con trỏ vào ô tìm kiếm / quét mã vạch ở quầy bán hàng' },
  { key: 'F8', desc: 'Giữ tạm đơn hàng hiện tại để phục vụ khách tiếp theo' },
  { key: 'Enter', desc: 'Thêm nhanh sản phẩm khớp mã SKU vào giỏ hàng' },
  { key: 'F9', desc: 'Thanh toán nhanh và xuất hoá đơn ngay lập tức' },
  { key: 'Esc', desc: 'Đóng nhanh hộp thoại / cửa sổ đang mở' },
  { key: 'USB HID', desc: 'Quét mã vạch ở bất kỳ đâu khi chưa bấm vào ô nhập liệu' },
];

export function GuideView({
  onNavigate,
  onOpenHardwareModal,
  onOpenCameraScanner,
  onOpenResetModal,
}: GuideViewProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<GuideCategory>('all');

  const sections: GuideSection[] = useMemo(
    () => [
      {
        id: 'start',
        category: 'start',
        number: '01',
        title: 'Thiết lập cửa hàng lần đầu trước khi bán',
        summary:
          'Khai báo tên tiệm, số điện thoại, địa chỉ và tài khoản ngân hàng nhận chuyển khoản để mọi hoá đơn in và mã VietQR hiển thị chính xác.',
        steps: [
          'Mở mục "Báo cáo & Cài đặt" ở thanh bên trái.',
          'Nhập Tên cửa hàng, Số điện thoại, Địa chỉ hiển thị trên đầu hoá đơn.',
          'Chọn Ngân hàng, nhập Số tài khoản và Tên chủ tài khoản để kích hoạt mã VietQR tự động.',
          'Nếu muốn bắt đầu bán thật từ 0 sản phẩm, bấm "Reset dữ liệu" và chọn "Xoá trắng toàn bộ dữ liệu (Về 0 hoàn toàn)".',
        ],
        tips: [
          'Mọi dữ liệu được lưu tự động trên trình duyệt hiện tại ngay sau mỗi thao tác.',
          'Nên cấu hình đúng ngân hàng trước khi dùng chức năng thanh toán Chuyển khoản.',
        ],
        actionLabel: 'Mở Cài đặt cửa hàng',
        onAction: () => onNavigate('reports'),
      },
      {
        id: 'pos-sell',
        category: 'pos',
        number: '02',
        title: 'Bán hàng nhanh, bán theo Thùng/Lẻ & Giá sỉ',
        summary:
          'Xử lý đơn hàng tốc độ cao cho khách lẻ và khách mua buôn với hỗ trợ đơn vị quy đổi, món ngoài danh mục và giữ đơn chờ.',
        steps: [
          'Nhấn chọn sản phẩm bên trái để thêm 1 đơn vị lẻ, hoặc nhấn nút "+ 1 Thùng / Lốc" ngay trên thẻ sản phẩm để bán nguyên kiện.',
          'Nếu lỡ quét 1 lon/gói lẻ mà khách mua cả thùng, bấm ngay nút "Đổi sang Thùng (X Lon)" dưới tên hàng trong giỏ hàng bên phải — phần mềm tự đổi giá thùng và trừ đúng số lon khi chốt đơn.',
          'Với sản phẩm có mã vạch vỏ thùng riêng khác mã lon lẻ, bạn có thể nhập thêm "Mã vạch thùng/lốc riêng" trong Kho hàng để quét vỏ thùng ra luôn 1 thùng.',
          'Khi khách mua đủ số lượng sỉ đã cài đặt, phần mềm tự động chuyển sang đơn giá sỉ.',
          'Với mặt hàng bán nhanh không cần lưu kho (đá viên, túi nilon, rau củ...), bấm "Món ngoài danh mục" để nhập tên và giá.',
          'Nếu khách đang chọn thêm đồ, bấm "Giữ đơn" để tạm lưu giỏ hàng và phục vụ người tiếp theo.',
        ],
        tips: [
          'Có thể chuyển đổi giảm giá theo số tiền (đ) hoặc phần trăm (%) ngay ở ô Giảm giá.',
          'Bấm "Chỉ hiện còn hàng" để ẩn các mặt hàng đã hết khỏi danh sách bán.',
        ],
        actionLabel: 'Mở Quầy bán hàng',
        onAction: () => onNavigate('pos'),
      },
      {
        id: 'pos-qr',
        category: 'pos',
        number: '03',
        title: 'Thanh toán Chuyển khoản, mã QR & Loa thông báo nhận tiền',
        summary:
          'Tạo mã VietQR chuẩn NAPAS tự động điền đúng số tiền và nội dung đơn hàng, kết hợp loa tự động phát chuông Ting-Ting và đọc to số tiền tiếng Việt.',
        steps: [
          'Ở quầy bán hàng, chọn phương thức thanh toán "Chuyển khoản". Mã VietQR đúng tổng tiền đơn hàng hiển thị ngay trên màn hình.',
          'Nếu khách muốn quét trước khi bạn bấm chốt đơn, bấm nút "In phiếu QR" hoặc bấm "Đọc loa" để phát âm báo số tiền cần chuyển.',
          'Khi bấm chốt đơn (hoặc thu nợ khách hàng), Loa thông báo tự động phát "Ting-Ting" và đọc to "Đã nhận thanh toán ... đồng" qua loa máy tính, Bluetooth hoặc Loa Wi-Fi / LAN.',
        ],
        tips: [
          'Nếu cửa hàng đã dùng loa tích hợp sẵn thông báo tiền về (TingBox / Loa ngân hàng / Loa Wi-Fi), bật tuỳ chọn tương ứng trong Thiết bị quầy -> Loa nhận tiền để loa hệ thống tự động tắt.',
          'Số tiền trên mã QR tự động thay đổi theo giảm giá và số lượng trong giỏ hàng.',
        ],
        actionLabel: 'Mở Quầy bán hàng',
        onAction: () => onNavigate('pos'),
      },
      {
        id: 'hardware',
        category: 'hardware',
        number: '04',
        title: 'Kết nối Máy in nhiệt, In tem, Máy quét mã, Loa & Mạng Wi-Fi / LAN',
        summary:
          'Tương thích máy in hoá đơn K58/K80 (USB, Serial, LAN/Wi-Fi cổng 9100), máy in tem nhãn TSPL2/ESC-POS, đầu đọc mã vạch 1D/QR mọi loại, Camera USB và Loa thông báo nhận tiền.',
        steps: [
          'Bấm nút "Thiết bị quầy" ở góc trên màn hình bán hàng để cấu hình Máy in hoá đơn, Máy in tem giá, Máy quét mã, Loa nhận tiền và Mạng Wi-Fi / LAN.',
          'Trong tab "Wi-Fi / LAN & Dò tìm": bấm "Dò tìm máy in LAN" để tự quét máy in cắm cáp mạng hoặc Wi-Fi (cổng 9100), gán thẳng làm Máy in hoá đơn hoặc Máy in tem, và quét mã QR địa chỉ IP để mở POS từ điện thoại/máy tính bảng.',
          'Trong tab "Máy in tem giá": chọn TSPL2 (Xprinter XP-350B/365B, TSC, Godex...) hoặc ESC/POS cuộn, chọn cỡ tem (35x22, 40x30, 50x30, 58x40 mm) và bấm "In thử 1 tem mẫu".',
          'Với máy quét mã vạch: cắm đầu đọc USB / không dây 2.4GHz / Bluetooth HID (hỗ trợ cả Enter, Tab và máy quét không tự xuống dòng), kết nối cổng Serial/COM hoặc bấm "Mở Camera" (hỗ trợ đổi Webcam USB / Camera sau).',
          'Nếu chưa nối máy in, hệ thống tự lưu tệp PDF chuẩn khổ giấy để bạn dễ kiểm tra và in lại bất kỳ lúc nào.',
        ],
        tips: [
          'Quét lại mã QR in trên hoá đơn giấy (hoặc tệp PDF đã lưu) để mở nhanh đúng hoá đơn đó khi khách cần kiểm tra hoặc hoàn trả.',
        ],
        actionLabel: 'Cấu hình Thiết bị quầy',
        onAction: onOpenHardwareModal,
      },
      {
        id: 'inventory',
        category: 'inventory',
        number: '05',
        title: 'Quản lý Kho hàng, In tem Mã vạch / QR & Xuất CSV',
        summary:
          'Theo dõi tồn kho, hạn sử dụng, nhập hàng từ nhà cung cấp, kiểm đếm hao hụt, in tem giá dán kệ bằng Mã vạch 1D hoặc Mã QR và xuất Excel CSV.',
        steps: [
          'Vào "Kho hàng" · Quét trực tiếp mã vạch sản phẩm (bằng máy quét hoặc "Quét mã nhập hàng"): nếu mã SKU đã có sẵn, phần mềm tự mở ngay phiếu nhập kho kèm mã SKU sẵn có; nếu là mã mới, hệ thống điền sẵn mã SKU để bạn thêm mới nhanh.',
          'Bấm "Thêm sản phẩm" để tạo hàng mới, thiết lập giá nhập, giá bán lẻ, ngưỡng sắp hết, hạn sử dụng và tuỳ chọn Thùng/Lốc + Giá sỉ.',
          'Khi hàng bị hư hỏng, hết hạn hoặc kiểm đếm thực tế bị lệch, bấm biểu tượng Kiểm kho để điều chỉnh tồn và lưu lại lý do.',
          'Bấm "In tem giá kệ" -> chọn chế độ "Mã vạch (Barcode)" (chuẩn EAN-13) hoặc "Mã QR". Sản phẩm chưa có mã vạch/QR sẽ tự tạo mã SKU ngẫu nhiên kèm ô nhập tay giá bán (hoặc bấm "Thêm tem tự nhập") rồi In / Lưu PDF khổ A4.',
        ],
        tips: [
          'File CSV xuất ra ở Kho hàng, Hoá đơn (tách từng dòng hàng), Sổ nợ, Thu-Chi và Lịch sử ca được định dạng chuẩn Excel (UTF-16LE chia cột rõ ràng trên cả Windows Tiếng Việt và Tiếng Anh), giữ nguyên số 0 đầu mã vạch/SĐT.',
        ],
        actionLabel: 'Mở Kho hàng',
        onAction: () => onNavigate('inventory'),
      },
      {
        id: 'credit',
        category: 'credit',
        number: '06',
        title: 'Quản lý Sổ ghi nợ khách quen & Thu nợ bằng QR',
        summary:
          'Thay thế sổ nợ giấy: theo dõi chính xác từng lần mua thiếu, nhập nợ cũ và thu nợ bằng tiền mặt hoặc quét QR.',
        steps: [
          'Vào "Sổ ghi nợ" · Bấm "Thêm khách" để lưu tên, số điện thoại, địa chỉ và có thể nhập luôn số "Nợ cũ chuyển từ sổ giấy".',
          'Khi bán hàng tại quầy, chọn tên khách và chọn phương thức "Ghi nợ" — số tiền tự động cộng vào dư nợ của khách.',
          'Nếu cần cộng thêm khoản nợ ngoài hoá đơn, bấm dấu "+" trên dòng khách hàng để ghi nợ bổ sung.',
          'Khi khách trả nợ, bấm "Thu nợ", nhập số tiền trả (một phần hoặc toàn bộ), chọn Tiền mặt hoặc Chuyển khoản QR (có nút in phiếu QR thu nợ đúng số tiền).',
        ],
        tips: [
          'Nếu huỷ / hoàn trả một hoá đơn ghi nợ, hệ thống tự động trừ lại số nợ tương ứng cho khách.',
        ],
        actionLabel: 'Mở Sổ ghi nợ',
        onAction: () => onNavigate('credit'),
      },
      {
        id: 'cashbook',
        category: 'cashbook',
        number: '07',
        title: 'Sổ quỹ Thu - Chi & Kiểm két chốt ca cuối ngày',
        summary:
          'Ghi lại mọi khoản chi phí phát sinh tại tiệm và kiểm kê tiền mặt trong ngăn kéo cuối mỗi ca hoặc cuối ngày.',
        steps: [
          'Vào "Sổ quỹ Thu-Chi" · Thiết lập "Tiền mặt đầu ca" khớp với tiền lẻ chuẩn bị sẵn trong két.',
          'Trong ngày, bấm "Lập phiếu chi" để ghi tiền mua túi nilon, đá lạnh, tiền điện nước, tiền ship hoặc nhập hàng trả tiền mặt.',
          'Cuối ngày, bấm "Check-out & Chốt ca" (hoặc "Kiểm két & Chốt ca"), đếm tiền mặt thực tế trong két và nhập vào ô kiểm đếm.',
          'Hệ thống đối chiếu tự động với doanh thu tiền mặt + thu nợ tiền mặt - chi tiền mặt để báo Khớp quỹ, Thừa hoặc Thiếu, rồi chuyển số dư thực tế làm tiền đầu ca tiếp theo.',
        ],
        tips: [
          'Các khoản chi phí ghi ở Sổ quỹ sẽ được trừ trực tiếp vào Lợi nhuận ròng trong Báo cáo.',
        ],
        actionLabel: 'Mở Sổ quỹ Thu-Chi',
        onAction: () => onNavigate('cashbook'),
      },
      {
        id: 'staff-shift',
        category: 'staff',
        number: '08',
        title: 'Đăng nhập Chủ/Nhân viên, Khoá PIN & Check-in / Check-out ca',
        summary:
          'Đăng nhập riêng cho Chủ cửa hàng và Nhân viên (Thu ngân, Thủ kho) với mã PIN bảo mật, phân quyền chi tiết và chấm công ca làm.',
        steps: [
          'Khi mở phần mềm, chọn tab "Chủ cửa hàng" hoặc "Nhân viên", chọn đúng tài khoản và nhập mã PIN (nếu đã cài) để đăng nhập.',
          'Vào "Nhân viên & Ca" · Chủ cửa hàng bấm "Thêm nhân viên" để tạo tài khoản Thu ngân, Thủ kho, cấp từng quyền và cài mã PIN 4–6 số (cả cho Chủ cửa hàng).',
          'Trước khi bắt đầu bán, nhân viên bấm "Check-in vào ca" (trên thanh đầu trang hoặc trong mục Nhân viên & Ca) để chọn ca và xác nhận tiền mặt đầu ca.',
          'Khi giao ca hoặc rời quầy, bấm tên nhân viên để đổi tài khoản hoặc bấm "Đăng xuất" ở góc trên để khoá về màn hình đăng nhập.',
          'Kết thúc ca, bấm "Check-out & Chốt ca" để ghi nhận thời lượng ca, doanh thu trong ca, chênh lệch két và xuất CSV lịch sử ca.',
        ],
        tips: [
          'Thu ngân không có quyền "Huỷ hoá đơn" hoặc "Reset dữ liệu" sẽ bị ẩn các nút nhạy cảm này để tránh thất thoát.',
        ],
        actionLabel: 'Mở Nhân viên & Ca',
        onAction: () => onNavigate('staff'),
      },
      {
        id: 'einvoice',
        category: 'einvoice',
        number: '09',
        title: 'Kết nối & Cấu hình Hoá đơn điện tử (MISA, Viettel, VNPT...)',
        summary:
          'Cấu hình đầy đủ thông số cửa hàng chuẩn Thông tư 91/2026/TT-BTC · Nghị định 254/2026/NĐ-CP (máy tính tiền hoặc có mã CQT), nhập trực tiếp biến kết nối API, xem trước XML và phát hành từng đơn hoặc hàng loạt.',
        steps: [
          'Vào "Hoá đơn điện tử" · Chọn nhà cung cấp đang sử dụng (MISA meInvoice, Viettel S-Invoice, VNPT, BKAV, EasyInvoice, FPT hoặc Webhook tuỳ chỉnh).',
          'Chọn Hình thức HĐĐT (Khởi tạo từ máy tính tiền MTT hoặc Có mã CQT thông thường), điền Mã số thuế 10/13 số, Mẫu số, Ký hiệu, Mã cửa hàng / Quầy tính tiền, Mã CQT (nếu có), Thuế suất GTGT và Số bắt đầu.',
          'Ở khung bên phải "Kết nối API & Biến môi trường máy chủ", nhập trực tiếp các biến kết nối (AppID, Token, Username, Password, URL...) rồi bấm "Lưu biến kết nối" và "Kiểm tra kết nối".',
          'Tại quầy Bán hàng (POS), bật tuỳ chọn "Tự động phát hành HĐĐT ngay sau khi thanh toán" hoặc tick "Khách lấy hoá đơn điện tử" — hoá đơn phát hành xong cho phép bấm "Tải XML TT91" ngay trên phiếu thu.',
        ],
        tips: [
          'Các biến môi trường bạn nhập được lưu riêng trên máy chủ (ẩn các trường mật khẩu sau khi lưu, không lưu trong bộ nhớ trình duyệt). Phần mềm vẫn xuất XML/JSON chuẩn TT91/2026 ngay cả khi chưa bật API trực tiếp.',
        ],
        actionLabel: 'Mở Hoá đơn điện tử',
        onAction: () => onNavigate('einvoice'),
      },
      {
        id: 'backup-reset',
        category: 'backup',
        number: '10',
        title: 'Cập nhật hệ thống, Sao lưu & Reset dữ liệu',
        summary:
          'Kiểm tra và cập nhật phiên bản mới, sao lưu JSON dự phòng hoặc xoá trắng dữ liệu.',
        steps: [
          'Vào "Báo cáo & Cài đặt" · Bấm "Cấu hình máy in & quét" để kết nối hoặc tự nhận diện máy in nhiệt, máy quét mã vạch.',
          'Trong "Báo cáo & Cài đặt" · Bấm "Cập nhật hệ thống" để kiểm tra và cập nhật phiên bản phần mềm mới nhất.',
          'Bấm "Tải sao lưu JSON" định kỳ để lưu một bản dự phòng toàn bộ hàng hoá, hoá đơn và sổ nợ về máy tính.',
          'Bấm "Reset dữ liệu về ban đầu" để chọn: (1) Xoá trắng toàn bộ dữ liệu về 0 (0 sản phẩm, 0 khách hàng, 0 giao dịch), (2) Làm mới sổ bán hàng (giữ lại danh mục sản phẩm), hoặc (3) Khôi phục dữ liệu mẫu tham khảo.',
        ],
        tips: [
          'Luôn tải một bản sao lưu JSON trước khi bấm Reset dữ liệu nếu bạn đang có dữ liệu bán hàng thật.',
        ],
        actionLabel: onOpenResetModal ? 'Mở tuỳ chọn Reset dữ liệu' : undefined,
        onAction: onOpenResetModal,
      },
    ],
    [onNavigate, onOpenHardwareModal, onOpenResetModal]
  );

  const categories: Array<{ id: GuideCategory; label: string }> = [
    { id: 'all', label: 'Tất cả (10)' },
    { id: 'start', label: 'Bắt đầu' },
    { id: 'pos', label: 'Bán hàng & QR' },
    { id: 'hardware', label: 'Máy in & Quét' },
    { id: 'inventory', label: 'Kho & Tem giá' },
    { id: 'credit', label: 'Sổ ghi nợ' },
    { id: 'cashbook', label: 'Sổ quỹ & Ca' },
    { id: 'staff', label: 'Phân quyền & Ca' },
    { id: 'einvoice', label: 'HĐĐT' },
    { id: 'backup', label: 'Sao lưu & Reset' },
  ];

  const filteredSections = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sections.filter((sec) => {
      if (category !== 'all' && sec.category !== category) return false;
      if (!q) return true;
      return (
        sec.title.toLowerCase().includes(q) ||
        sec.summary.toLowerCase().includes(q) ||
        sec.steps.some((s) => s.toLowerCase().includes(q)) ||
        sec.tips.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [sections, search, category]);

  return (
    <div className="space-y-6">
      {/* Header / Search & Quick Hardware Shortcuts */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-teal-700">
              <BookOpen className="w-4 h-4" />
              <span className="text-xs font-semibold">Tài liệu hướng dẫn sử dụng toàn bộ phần mềm</span>
            </div>
            <h2 className="font-display text-lg font-bold text-slate-900">
              Hướng dẫn vận hành cửa hàng tạp hoá từ A đến Z
            </h2>
            <p className="text-xs text-slate-500">
              Tìm nhanh thao tác bạn cần hoặc bấm nút chuyển thẳng tới từng màn hình chức năng.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenHardwareModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5 text-teal-700" />
              Cấu hình máy in
            </button>
            {onOpenCameraScanner && (
              <button
                type="button"
                onClick={onOpenCameraScanner}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5 text-teal-700" />
                Thử quét Camera
              </button>
            )}
            {onOpenResetModal && (
              <button
                type="button"
                onClick={onOpenResetModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset dữ liệu
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-col lg:flex-row lg:items-center gap-3 pt-1">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm hướng dẫn: VietQR, máy in, thùng, ghi nợ, chốt ca, reset..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 focus:bg-white"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md overflow-x-auto">
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  category === cat.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Keyboard Shortcuts Reference Strip */}
      <div className="bg-white border border-slate-200 rounded-lg p-4">
        <div className="flex items-center gap-2 mb-3">
          <Keyboard className="w-4 h-4 text-teal-700" />
          <h3 className="text-sm font-semibold text-slate-900">
            Phím tắt thao tác nhanh tại quầy thu ngân
          </h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {SHORTCUTS.map((sc) => (
            <div
              key={sc.key}
              className="bg-slate-50 border border-slate-200 rounded-md px-3.5 py-2.5 flex items-start gap-2.5"
            >
              <kbd className="font-mono-tabular text-xs font-bold text-teal-800 bg-white border border-slate-300 rounded px-2 py-0.5 shrink-0">
                {sc.key}
              </kbd>
              <p className="text-xs text-slate-600 leading-relaxed">{sc.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Sections List */}
      {filteredSections.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center">
          <p className="text-sm font-medium text-slate-900">
            Không tìm thấy mục hướng dẫn khớp từ khoá &ldquo;{search}&rdquo;
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategory('all');
            }}
            className="mt-3 px-3.5 py-1.5 text-xs font-medium text-teal-700 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100"
          >
            Xem toàn bộ 10 phần hướng dẫn
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
          {filteredSections.map((sec) => (
            <article
              key={sec.id}
              className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                  <div>
                    <p className="font-mono-tabular text-xs font-semibold text-teal-700">
                      Phần {sec.number}
                    </p>
                    <h3 className="text-base font-semibold text-slate-900 mt-0.5">
                      {sec.title}
                    </h3>
                  </div>
                </div>

                <p className="text-xs text-slate-600 leading-relaxed">{sec.summary}</p>

                <ol className="space-y-2 text-xs text-slate-800">
                  {sec.steps.map((step, idx) => (
                    <li key={idx} className="flex items-start gap-2.5">
                      <span className="font-mono-tabular text-[11px] font-semibold text-slate-500 pt-0.5 shrink-0">
                        {idx + 1}.
                      </span>
                      <span className="leading-relaxed">{step}</span>
                    </li>
                  ))}
                </ol>

                {sec.tips.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-md p-3 space-y-1">
                    <p className="text-[11px] font-semibold text-slate-700">Lưu ý thực tế</p>
                    {sec.tips.map((tip, idx) => (
                      <p key={idx} className="text-xs text-slate-600 leading-relaxed">
                        · {tip}
                      </p>
                    ))}
                  </div>
                )}
              </div>

              {sec.actionLabel && sec.onAction && (
                <div className="pt-2 border-t border-slate-100 flex justify-end">
                  <button
                    type="button"
                    onClick={sec.onAction}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 rounded-md hover:bg-teal-100 transition-colors whitespace-nowrap"
                  >
                    <span>{sec.actionLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
