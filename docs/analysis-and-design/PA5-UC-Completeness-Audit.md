# Báo Cáo Rà Soát Mức Độ Hoàn Thiện Chức Năng Theo Use Case (PA5)

**Dự án:** ShelfHelp — Smart Library Management System  
**Ngày lập báo cáo:** 06/12/2026  
**Phạm vi đối chiếu:**
- Đặc tả 32 Use Case PA5: [`docs/management/PA5/use-case/use-case-specifications/UC01.md`](../management/PA5/use-case/use-case-specifications/UC01.md) – [`UC32.md`](../management/PA5/use-case/use-case-specifications/UC32.md)
- Sơ đồ & danh mục UC PA5: [`docs/management/PA5/use-case/Use-Case-Diagrams.md`](../management/PA5/use-case/Use-Case-Diagrams.md)
- Tài liệu cắt giảm phạm vi & nhật ký thay đổi PA5: [`PA5-Scope-Cuts.md`](./PA5-Scope-Cuts.md), [`docs/management/PA5/Changes.md`](../management/PA5/Changes.md)
- Mã nguồn thực tế trong `src/`: Frontend React (`src/frontend/src/`), Supabase Edge Functions (`src/supabase/functions/`), và 25 SQL migrations (`0001_init.sql` đến `0025_ai_assistant.sql`).

> **Quy ước đánh giá:** Các hạng mục đã chủ động cắt giảm hoặc điều chỉnh trong `PA5-Scope-Cuts.md` và `Changes.md` (Sentry, Cloudflare Turnstile, Vitest/MSW, `embed-queue`, `copy_events`, custom `job_runs`, TanStack Query, React Router, bảng `settings`, bộ `_shared/adapters/`, tách trang Home/Browse riêng, bỏ deep-link ở UC-28 v1.1, bỏ starter chips/level badge ở UC-17 v1.2, đổi in PDF sang xuất PNG ở UC-11 v1.1) **không bị tính là thiếu**.

---

## 1. Tổng Quan Mức Độ Hoàn Thiện

Đồ án **chưa đầy đủ 100% theo đặc tả 32 Use Case**, hiện hoàn thiện khoảng **70–75% khối lượng chức năng cốt lõi**:

| Trạng thái | Ký hiệu | Số lượng | Tỷ lệ | Ý nghĩa |
| :--- | :---: | :---: | :---: | :--- |
| **Đầy đủ** | `FULL` | **8 / 32** | 25.0% | Toàn bộ luồng chính và các luồng phụ trọng yếu đã chạy hoàn chỉnh (chỉ còn vài sai khác/tối ưu nhỏ). |
| **Một phần** | `PARTIAL` | **19 / 32** | 59.4% | Luồng cốt lõi đã có, nhưng còn thiếu luồng phụ, thiếu UI cho vai trò Admin, thiếu job nền, hoặc có lỗi logic/kết nối. |
| **Chưa làm** | `MISSING` | **5 / 32** | 15.6% | Chưa triển khai DB/API; giao diện mới chỉ là màn hình giữ chỗ (*placeholder / under development*). |

### Thống kê theo 5 nhóm sơ đồ Use Case (PA5)

| Nhóm sơ đồ | Phạm vi UC | Tổng | `FULL` | `PARTIAL` | `MISSING` |
| :--- | :--- | :---: | :---: | :---: | :---: |
| 1. Tài khoản, thành viên & thông báo | UC-01..05, UC-28, UC-32 | 7 | 0 | 7 | 0 |
| 2. Tìm kiếm & lựa chọn sách | UC-06..09, UC-14, UC-16, UC-17 | 7 | 1 | 5 | 1 |
| 3. Thanh toán, mượn trả & mất sách | UC-10..13, UC-15, UC-18 | 6 | 0 | 6 | 0 |
| 4. Vận hành quầy & kho sách (Admin) | UC-19..23, UC-26, UC-29, UC-30 | 8 | 7 | 1 | 0 |
| 5. Mua sắm, thống kê & quản trị (Admin) | UC-24, UC-25, UC-27, UC-31 | 4 | 0 | 0 | 4 |
| **Tổng cộng** | **UC-01 đến UC-32** | **32** | **8** | **19** | **5** |

---

## 2. Bảng Ma Trận Tổng Hợp 32 Use Cases

| UC | Tên Use Case | Tác nhân chính | Trạng thái | Tóm tắt ngắn gọn |
| :--- | :--- | :--- | :---: | :--- |
| **UC-01** | Register for library access | Student | `PARTIAL` | Đã có form + Edge Function + trigger; lỗi không tự gửi email OTP khi đăng ký và nút "I have verified" luôn cho qua thành công. |
| **UC-02** | Sign in and sign out | Student, Librarian | `PARTIAL` | Đăng nhập email/pass, 403, đăng xuất OK; lỗi đăng nhập bằng MSSV bị RLS chặn; thiếu lockout 5 lần/10p và "Keep me signed in". |
| **UC-03** | Recover account credentials | Student | `PARTIAL` | Form gửi/đổi mật khẩu có sẵn; **lỗi nặng:** link reset tạo session nên `App.jsx` đẩy vào trang chính thay vì `ResetPasswordPage`. |
| **UC-04** | Manage personal profile | Student, Librarian | `PARTIAL` | Reader sửa hồ sơ, đổi mật khẩu, upload avatar ≤300KB OK; **thiếu UI cho Admin**, thiếu crop tương tác & chụp camera. |
| **UC-05** | Manage membership | Student | `PARTIAL` | Reader mua/gia hạn online + snapshot + entitlements chạy tốt; **thiếu mua/gia hạn tại quầy (Admin)**, UI fail/cancel, gói Upcoming/Expired, cron nhắc hết hạn. |
| **UC-06** | Discover and inspect books | Student | `PARTIAL` | Discover, tìm kiếm `rpc_search_books`, lọc/sắp xếp, Book Detail đầy đủ; thiếu chế độ khách, `copies` chưa bật Realtime, lỗi font UTF-8 trong `normalize_vi_exact`. |
| **UC-07** | Find a book by barcode | Student | `PARTIAL` | Camera, `BarcodeDetector`, checksum ISBN, nhập tay OK; thiếu fallback ZXing-Wasm cho Firefox/Safari desktop và nút Suggest Book. |
| **UC-08** | Manage a book wishlist | Student | `PARTIAL` | Thêm/xóa/danh sách/giới hạn 50 sách OK; **thiếu thông báo tự động khi sách có sẵn trở lại (`POL-07`)**, chưa chặn wishlist sách đang sẵn có. |
| **UC-09** | Manage borrowing cart | Student | `PARTIAL` | Giỏ mượn DB, tính phí, hạn mức OK; **lỗi:** `rpc_checkout_cart` bỏ qua `duration_days` trong giỏ và ép tối đa; chưa tính reservation ready vào quota. |
| **UC-10** | Check out books | Student | `PARTIAL` | Checkout nguyên tử (`SKIP LOCKED`), idempotency, QR 6 số, hạn 48h OK; thiếu cron hết hạn 30p/48h, thiếu UI/API hủy hoặc đổi trả quầy từ My Loans, thiếu thông báo checkout. |
| **UC-11** | View loans, charges & payment history | Student | `PARTIAL` | My Loans, Fines, Payment History v1.1 + xuất ảnh PNG biên lai OK; thiếu phạt cộng dồn theo ngày/mức trần, lệch mức phạt `5,000₫` vs `2,000₫`, thiếu tìm kiếm/lọc/Realtime. |
| **UC-12** | Renew a loan | Student | `PARTIAL` | Gia hạn miễn phí theo entitlement & kiểm tra hàng đợi OK; thiếu gia hạn có phí cho non-member (Premium), thiếu `FOR UPDATE` lock & check nợ/quá hạn ở server. |
| **UC-13** | Pay a charge | Student, Librarian | `PARTIAL` | Trả phạt online (Reader) & Counter Payments (Admin) OK; thiếu phiên thanh toán 30p/retry/chuyển quầy, thiếu `idempotency_key`; **lỗi** tự mở `restricted` khi còn sách `lost`. |
| **UC-14** | Reserve an unavailable book | Student | `PARTIAL` | Backend đặt trước/hủy/tự đôn hàng FIFO có sẵn; **lỗi nặng:** `ReservationsPage` không có nút mở ở menu Reader và query sai cột `books.cover_url`; backend thiếu check ban/quota 3/trùng mượn & cron hold 48h. |
| **UC-15** | Rate and review a returned book | Student | `PARTIAL` | Đánh giá từ My Loans → History + đồng bộ `rating_avg` OK; **thiếu UI sửa đánh giá**, không đánh giá được từ Book Detail, lệch ràng buộc độ dài/bắt buộc. |
| **UC-16** | Manage book suggestions | Student | `MISSING` | Chỉ có khung placeholder tại `App.jsx` (không gửi được); chưa có bảng DB, RPC, Edge Function. |
| **UC-17** | Get research recommendations | Student | `FULL` | Hoàn chỉnh pgvector HNSW + Gemini RAG (`chat-send`), lịch sử chat, rate limit chống xóa chat, thẻ sách live, 18 test pgTAP. |
| **UC-18** | Resolve a lost-book case | Student, Librarian | `PARTIAL` | Admin đánh dấu mất + thu hồi vật lý & hoàn/đảo biên lai 90 ngày OK; thiếu cron tự chuyển mất sau 60 ngày, thiếu đóng case khi trả phí đền bù, **thiếu màn hình Admin People & checklist khôi phục**. |
| **UC-19** | Maintain catalog and copies | Librarian | `FULL` | CRUD sách, tra cứu ISBN, quản lý bản sao, CSV import, in mã vạch Code 128, đồng bộ embedding inline + backfill script. |
| **UC-20** | Hand over requested books | Librarian | `FULL` | Giao sách tại quầy, đối chiếu barcode, ảnh tình trạng đầu ra (tối đa 3 ảnh), thu phí quầy & xuất biên lai, giao một phần. |
| **UC-21** | Process a book return | Librarian | `FULL` | Quét barcode trả sách, ảnh đầu ra/vào, phạt quá hạn/hư hỏng, thu ngay hoặc ghi nợ, thu hồi sách mất, đôn FIFO, sửa tình trạng có audit. |
| **UC-22** | Assess damage and write off copies | Librarian | `FULL` | Phiếu thanh lý `WO-YYYY-XXXX` (3 lý do, ảnh minh chứng, lưu nháp/hủy/hoàn tất bất biến, in phiếu) + đánh dấu mất sách tại quầy. |
| **UC-23** | Manage receipts and reversals | Librarian | `PARTIAL` | Sổ cái bất biến `/admin/money` + KPI doanh thu/nợ OK; **thiếu xem chi tiết/in biên lai, tạo biên lai thủ công (`manual`), đảo ngược/hoàn tiền tổng quát, lọc ngày/phương thức, xuất log**. |
| **UC-24** | Plan book acquisitions | Librarian | `MISSING` | `/admin/acquisitions` là màn hình placeholder *"under development"*; chưa có DB/API duyệt đề xuất & tạo lô nhập. |
| **UC-25** | Receive an acquisition shipment | Librarian | `MISSING` | Chung placeholder `/admin/acquisitions`; mới có enum `'batch_receipt'` trong `inventory_transactions`. |
| **UC-26** | Review inventory history | Librarian | `FULL` | Nhật ký kho bất biến, phân trang 50 dòng, đủ 5 bộ lọc, truy vết theo mã bản sao, xuất CSV/PDF/Excel giới hạn 20,000 dòng. |
| **UC-27** | Review analytics and export reports | Librarian | `MISSING` | `/admin/dashboard` và `/admin/reports` là màn hình placeholder; chưa có `get_dashboard_kpis`, `get_rankings` hay báo cáo xuất file. |
| **UC-28** | View notifications | Student, Librarian | `PARTIAL` | Bell + Notification Center + Realtime + cron TTL 90 ngày cho cả 2 vai trò OK; **thiếu toàn bộ cron thông báo tự động & worker gửi `email_outbox`**. |
| **UC-29** | Oversee reservation queues | Librarian | `FULL` | Xem hàng đợi theo sách/phẳng, đếm ngược 48h, hủy có lý do (không strike) + tự đôn FIFO, xem lịch sử strike. |
| **UC-30** | Review due items and send reminders | Librarian | `FULL` | Nhóm theo ngày/tuần, 5 bộ lọc quá hạn, nhãn gần mốc 60 ngày, nhắc lẻ & hàng loạt có cooldown 24h. |
| **UC-31** | Manage student accounts | Librarian | `MISSING` | `/admin/people` là placeholder; chưa có danh bạ SV, `view_student` audit, Set Inactive, Restore checklist, counter membership. |
| **UC-32** | Manage active sessions | Student, Librarian | `PARTIAL` | Backend RPC/Edge Function + `audit_logs` đầy đủ; **lỗi lệch tên field ở Reader** (mọi phiên hiện `"Unknown device"`) và **thiếu UI cho Admin**. |

---

## 3. Các Lỗi (Bug) Nghiêm Trọng Cần Sửa Gấp

Các lỗi sau ảnh hưởng trực tiếp đến các chức năng đã triển khai và sẽ gây lỗi ngay khi kiểm thử/demo:

| Mã lỗi | UC liên quan | Vị trí mã nguồn | Mô tả lỗi & tác động |
| :---: | :---: | :--- | :--- |
| **BUG-01** | UC-03 | `src/frontend/src/app/App.jsx` (L468–598), `AuthContext.jsx` | Khi người dùng bấm link khôi phục mật khẩu từ email, Supabase tự tạo recovery session nên `App.jsx` đi vào nhánh `if (user)` và mở giao diện chính thay vì hiển thị `ResetPasswordPage` (đang nằm ở nhánh chưa đăng nhập). |
| **BUG-02** | UC-01 | `src/supabase/functions/register-student/index.ts` (L81–87), `VerifyOtpPage.jsx` (L97–105) | `admin.createUser({ email_confirm: false })` không tự gửi email xác thực lần đầu (người dùng buộc phải bấm Resend). Đồng thời nút *"I have verified"* gọi `onVerified()` kể cả khi tài khoản chưa chuyển sang `active`. |
| **BUG-03** | UC-14 | `src/frontend/src/features/reader/components/ReaderLayout.jsx`, `ReservationsPage.jsx` (L30) | `ReservationsPage` không có bất kỳ nút/menu nào để người dùng truy cập. Ngoài ra trang này query cột `books.cover_url` không tồn tại (cột thực tế là `cover_path`), gây lỗi truy vấn. |
| **BUG-04** | UC-32 | `src/frontend/src/features/reader/profile/ProfilePage.jsx` (L736–737) vs `0021_membership_sessions_and_profile.sql` (L556–568) | RPC trả về `user_agent` và `approximate_ip`, nhưng Frontend đọc `session.device`, `session.browser`, `session.location` (`undefined`) khiến mọi phiên đăng nhập đều hiển thị `"Unknown device"` / `"Unknown browser · Unknown location"`. |
| **BUG-05** | UC-02 | `src/frontend/src/features/auth/LoginPage.jsx` (L29–38), `0001_init.sql` (L274–276) | Đăng nhập bằng Student ID thực hiện query trực tiếp bảng `profiles` ở trạng thái chưa đăng nhập (`anon`), bị chính sách RLS `to authenticated` chặn nên luôn trả về `null`. |
| **BUG-06** | UC-09, UC-10 | `src/supabase/migrations/0014_uc_alignment_fixes.sql` (L188–193) | `rpc_checkout_cart` bỏ qua `duration_days` mà sinh viên chọn trong giỏ và luôn gán giá trị lớn nhất của gói (thành viên chọn mượn 7 ngày bị ép thành 14 ngày). |
| **BUG-07** | UC-13, UC-18 | `src/supabase/migrations/0024_profile_and_fine_event_notifications.sql` (L97), `0020` (L539–542) | `rpc_pay_reader_charges` tự động mở khóa `profiles.status = 'active'` khi `debt = 0` mà không kiểm tra còn sách `lost` chưa xử lý hay không (và bỏ qua bước thủ thư duyệt khôi phục theo UC-18). |
| **BUG-08** | UC-06 | `src/supabase/migrations/0006_catalog_wishlist_cart_checkout.sql` (L57–59) | Hàm SQL `normalize_vi_exact` bị lỗi mã hóa UTF-8 (mojibake ở các chuỗi dấu tiếng Việt như `'oĂ '`, `'Ă²a'`), làm giảm độ chính xác chuẩn hóa dấu kiểu cũ/mới trong Postgres. |

---

## 4. Chi Tiết 5 Use Case Chưa Triển Khai (`MISSING`)

Tất cả 5 UC dưới đây **không nằm trong danh sách cắt giảm PA5**, hiện mới chỉ có mục điều hướng và khung giữ chỗ:

1. **UC-16 — Manage book suggestions (Reader)**
   - **Hiện trạng:** `App.jsx` (L195–236) chỉ hiển thị 2 ô input đọc dữ liệu prefill từ ShelfHelp AI kèm thông báo *"The full Book Suggestions workflow (UC-16) will be connected here"*, không có nút Submit.
   - **Cần bổ sung:** Bảng `suggestions`, `suggestion_groups`; form gửi đề xuất (Tên sách, Tác giả, ISBN/URL, Lý do 10–500 ký tự); phát hiện trùng trong danh mục/nhóm đề xuất & gộp phiếu bầu; giới hạn tối đa 5 đề xuất đang mở; trang *"My Suggestions"* theo dõi trạng thái, xem lý do từ chối và rút đề xuất.
2. **UC-24 — Plan book acquisitions (Admin)**
   - **Hiện trạng:** `/admin/acquisitions` trỏ vào màn hình placeholder (`App.jsx` L525–533).
   - **Cần bổ sung:** Màn hình duyệt nhóm đề xuất sinh viên (xem lý do, từ chối kèm lý do + thông báo cho người đề xuất, đưa vào lô nhập); tạo & quản lý lô nhập (`batches`, `batch_lines`, `batch_activity`), chỉnh sửa số lượng, khóa trạng thái `ordered`.
3. **UC-25 — Receive an acquisition shipment (Admin)**
   - **Hiện trạng:** Chung màn hình placeholder `/admin/acquisitions` (mới có enum `'batch_receipt'` trong `inventory_transactions`).
   - **Cần bổ sung:** Giao diện nhận hàng theo từng dòng trong lô `ordered`, gán vị trí kệ tạm, tự tạo bản sao và ghi `inventory_transactions` loại `batch_receipt`, tự động đóng lô khi đã nhận đủ và thông báo tới sinh viên đã đề xuất.
4. **UC-27 — Review analytics and export reports (Admin)**
   - **Hiện trạng:** `/admin/dashboard` và `/admin/reports` đều là màn hình placeholder (`App.jsx` L525–533).
   - **Cần bổ sung:** SQL RPC `get_dashboard_kpis`, `get_rankings`; trang Dashboard gồm 8 thẻ KPI, bộ chọn khoảng thời gian, biểu đồ xu hướng mượn theo thể loại, Top 10 sách mượn nhiều; trang Reports với 3 mẫu báo cáo (*Circulation*, *Fines & Revenues*, *Inventory*) hỗ trợ xuất CSV/Excel/PDF (font tiếng Việt, giới hạn 20,000 dòng).
5. **UC-31 — Manage student accounts (Admin)**
   - **Hiện trạng:** `/admin/people` là màn hình placeholder (`App.jsx` L525–533).
   - **Cần bổ sung:** Danh bạ & tìm kiếm sinh viên, trang chi tiết sinh viên có ghi `audit_logs` (`view_student`), xem lịch sử membership & strike; chức năng **Set Inactive** (kèm khóa Supabase Auth), **Restore Account** từ `restricted` với checklist 3 điều kiện (khép kín UC-18), và **đăng ký/gia hạn/hoàn tiền membership tại quầy** (khép kín UC-05).

---

## 5. Chi Tiết Các Khoảng Trống Ở Nhóm `PARTIAL` & `FULL`

### 5.1 Nhóm Tài khoản, Thành viên, Thông báo & Phiên (`UC-01..05, UC-28, UC-32`)
- **UC-01:** Thiếu nút chuyển nhanh sang Sign In / Forgot Password khi trùng email/MSSV; chưa xóa ô mật khẩu khi validate lỗi; chưa có màn hình báo link hết hạn; `AuthInput.jsx` thiếu `htmlFor`/`id`/`aria-invalid`; chưa có cron `unverified-cleanup`.
- **UC-02:** Thiếu khóa tạm 10 phút sau 5 lần đăng nhập sai (`Retry-After`); thiếu checkbox *"Keep me signed in"* (`localStorage` vs `sessionStorage`); báo sai lỗi với tài khoản chưa xác thực email; tài khoản `inactive` chỉ hiển thị màn hình chặn thay vì tự thu hồi phiên ngay.
- **UC-03:** Ngoài BUG-01, `config.toml` chưa liệt kê đường dẫn `/reset-password` trong `additional_redirect_urls`; đổi mật khẩu xong chưa gọi `revoke-other-sessions` và chưa đăng xuất phiên recovery; `ForgotPasswordPage` nuốt lỗi `429` trong khối `catch`.
- **UC-04:** Thiếu toàn bộ màn hình hồ sơ/đổi mật khẩu/avatar cho **Admin** (`AdminLayout.jsx`); Reader mới có auto-crop trung tâm (chưa có khung crop tương tác) và chưa có chức năng chụp ảnh bằng camera.
- **UC-05:** Thiếu luồng bán/gia hạn tại quầy của Admin; `MembershipCheckout` hardcode `outcome: 'succeed'` (chưa có nút giả lập Fail/Cancel trên UI dù backend đã hỗ trợ); chưa chặn nút mua trên UI với tài khoản `restricted`; chưa hiển thị gói `Upcoming` (gia hạn gối đầu) và `Expired`; chưa có liên kết xem biên lai trực tiếp từ màn hình thành công.
- **UC-28:** Thiếu toast nổi khi có thông báo Realtime mới; `AdminLayout` đang tính badge chưa đọc từ tối đa 20 dòng gần nhất thay vì tổng chính xác; Reader dùng 1 biểu tượng chuông chung cho mọi loại thông báo; thiếu toàn bộ cron tạo thông báo tự động & worker gửi `email_outbox`.
- **UC-32:** Ngoài BUG-04, thiếu màn hình Active Sessions cho **Admin**; chưa hiển thị số phiên trong modal xác nhận bulk revoke; chưa xử lý thông báo riêng cho `already_revoked`; chưa phát hiện phiên bị thu hồi từ xa để hiện banner giải thích khi văng ra trang Login.

### 5.2 Nhóm Tìm kiếm, Yêu thích, Giỏ mượn, Đặt trước & AI (`UC-06..09, UC-14, UC-17`)
- **UC-06:** Không cho khách chưa đăng nhập duyệt danh mục (`books` bị thu hồi `SELECT` với `anon`); `public.copies` chưa được thêm vào publication `supabase_realtime`; thẻ sách chưa có đánh giá hiển thị mặc định `'4.8'` thay vì `'—'` (`CataloguePage.jsx` L364); danh sách review trên Book Detail giới hạn cố định 20 dòng (không phân trang).
- **UC-07:** Chỉ hỗ trợ `window.BarcodeDetector` (không quét được tự động trên Firefox/Safari desktop do chưa có fallback ZXing-Wasm); chưa có âm thanh/rung phản hồi khi quét trúng; thiếu nút bấm chuyển sang UC-16 kèm ISBN.
- **UC-08:** Thiếu hoàn toàn cơ chế tự động gửi thông báo (in-app + email, chống trùng 24h) khi sách trong wishlist có bản sao `available` và không có hàng đợi; vẫn cho phép thêm sách đang còn sẵn vào wishlist; thiếu nút *"Add to Cart"* trực tiếp trên thẻ sách ở trang Wishlist; chưa xóa wishlist khi tài khoản chuyển `inactive`.
- **UC-09:** Ngoài BUG-06, `CartProvider` và `rpc_checkout_cart` chưa cộng số sách `reservations.status = 'ready_for_pickup'` vào hạn mức mượn đồng thời; chưa có Realtime cập nhật tồn kho ngay trên trang giỏ; ghi trực tiếp vào `cart_items` chưa có trigger/RPC kiểm tra tồn kho và nợ; banner gợi ý nâng cấp thành viên chưa bấm mở trang Membership được.
- **UC-14:** Ngoài BUG-03, `rpc_reserve_book` (`0022`) thiếu kiểm tra `reservation_ban_until`, giới hạn tối đa 3 lượt đặt trước, trùng sách đang mượn trong `loan_items`, và kiểm tra sách còn lưu hành (`available_copies = 0` và không bị mất/thanh lý hết); Book Detail chưa hiện độ dài hàng đợi (`Queue: X waiting`), chưa có hộp thoại xác nhận chính sách và chưa vô hiệu hóa nút đặt trước cho non-member; thiếu cron hết hạn hold 48h & cộng strike.
- **UC-17 (`FULL`):** Đã rất hoàn thiện theo đặc tả UC-17 v1.2 & `PA5-Scope-Cuts.md`. Lưu ý nhỏ: chưa có cron `ttl-cleanup` dọn `chats` quá hạn 30 ngày; hiệu ứng gõ chữ là progressive reveal phía client (không phải SSE streaming); mặc định `DEFAULT_CHAT_MODEL` ở `_shared/ai.ts` là `'gemini-3.5-flash-lite'` (cần đảm bảo biến môi trường `GEMINI_CHAT_MODEL` đúng tên model hợp lệ).

### 5.3 Nhóm Checkout, Mượn trả, Gia hạn, Thanh toán, Đánh giá & Mất sách (`UC-10..13, UC-15, UC-18`)
- **UC-10:** Thiếu cron hủy đơn quá hạn thanh toán 30 phút & quá hạn nhận sách 48 giờ; `rpc_cancel_loan_item` (`0006`) đã bị khóa quyền gọi từ client nhưng chưa có Edge Function & UI trên `My Loans` để sinh viên tự hủy hoặc chuyển sang trả tại quầy; chưa gửi thông báo/email xác nhận checkout; nhánh `cancel` trong `complete-simulated-payment` trả bản sao về `available` mà chưa đôn hàng đợi đặt trước (`POL-07`).
- **UC-11:** Chưa hiển thị tiền phạt cộng dồn trực tiếp trên thẻ sách quá hạn và ngày dự kiến chuyển mất; thiếu đồng hồ đếm ngược 48h & đồng bộ lệch giờ client-server trên đơn chờ lấy; thiếu tìm kiếm/lọc/phân trang/Realtime trên `My Loans`; màn hình biên lai chưa hiển thị watermark *"Reversed"* và liên kết tới `reverses_receipt_id`.
- **UC-12:** Chưa có luồng gia hạn **có phí** cho non-member đang mượn sách Premium (hiện được gia hạn miễn phí); `rpc_renew_loan` (`0022`) thiếu `FOR UPDATE` lock trên `loan_items`, thiếu kiểm tra `debt_outstanding > 0` và `due_at < app_now()` ở server, thiếu ghi `audit_logs`; UI `LoansPage` chưa có hộp thoại xác nhận ngày hết hạn mới trước khi gia hạn.
- **UC-13:** Chưa có vòng đời phiên thanh toán 30 phút / thử lại / chuyển sang trả tại quầy cho phạt online; `pay-reader-charges` và `record-counter-payment` chưa nhận `idempotency_key`; dính BUG-07 tự mở khóa `restricted` khi còn sách `lost`.
- **UC-15:** Không có nút/màn hình **Sửa đánh giá** sau khi đã gửi (dù RPC đã dùng `ON CONFLICT DO UPDATE`); không cho đánh giá từ trang Book Detail; ràng buộc hiện tại bắt buộc nhập `headline` (≤80) và `comment` (≤500) thay vì `comment` tùy chọn (≤1,000), khóa duy nhất theo `(uid, loan_item_id)` thay vì `(uid, book_id)`; chưa có popup nhắc đánh giá có thể đóng tạm (*Skip / Later*).
- **UC-18:** Chưa có cron tự động chuyển sách quá hạn 60 ngày sang `lost`; khi sinh viên thanh toán `loss_fee` (Path B) hệ thống **chưa** cập nhật `lost_resolved_at` và **chưa** miễn khoản `overdue_fine` cũ (gây phạt kép); khi trả lại sách mất trong 90 ngày sau khi đã nộp tiền, chưa khôi phục lại khoản phạt quá hạn đã miễn trước đó; thiếu nút *"Request Review"* trên banner `restricted` của sinh viên và thiếu màn hình duyệt khôi phục ở Admin (UC-31).

### 5.4 Nhóm Vận hành Quầy, Kho & Biên lai (Admin — `UC-19..23, UC-26, UC-29, UC-30`)
- **UC-23 (`PARTIAL` — lớn nhất trong nhóm Admin đã mở):** `FinancialLedgerPage.jsx` hiện chỉ là bảng xem sổ cái. Còn thiếu:
  - Màn hình/drawer **Chi tiết biên lai** và **In phiếu biên lai** (`FR-RCPT-03`).
  - Form & Edge Function **Tạo biên lai thủ công** (`manual = true`, lý do bắt buộc — `FR-RCPT-04`).
  - Luồng **Đảo ngược / Hoàn tiền biên lai tổng quát** (`reverse-receipt`, chọn lý do, tùy chọn mở lại nợ hoặc miễn nợ, chấm dứt membership nếu hoàn biên lai membership — `FR-RCPT-05`).
  - Bộ lọc theo **Khoảng ngày**, **Phương thức thanh toán**, **Trạng thái (Valid/Reversed)** và **Xuất sổ biên lai CSV/Excel/PDF**.
- **Nhóm đã `FULL` (`UC-19, 20, 21, 22, 26, 29, 30`) — các lưu ý nhỏ:**
  - `UC-19`: `rpc_add_copies` và `rpc_save_book` thêm bản sao `available` mới nhưng chưa gọi hàm đôn hàng đợi đặt trước; `import-books` chạy đồng bộ không tạo embedding inline (phụ thuộc backfill script).
  - `UC-20`: Quét mã vạch lúc giao hiện là tùy chọn; giao hàng loạt nhiều cuốn đang gán cứng `condition_out: 'good'`; chưa hiển thị hạng thành viên trong drawer giao sách.
  - `UC-21`: Chịu chung lệch mức phạt `5,000₫/ngày` vs `2,000₫/ngày` và lỗi tự mở khóa `restricted` khi thu hồi sách mất.
  - `UC-22`: Tìm bản sao để thanh lý chỉ hỗ trợ khớp chính xác `barcode` (chưa tìm theo tên sách); hủy hàng đợi theo `POL-07` khi hết bản sao lưu hành chưa gửi thông báo cho sinh viên bị hủy; `mark-loan-lost` chưa đánh dấu `charges.frozen = true` cho phạt quá hạn cũ.
  - `UC-26`: Chưa gắn link nhảy sang `/admin/circulation` cho tham chiếu `loan_item`; xuất PDF dùng `window.print()`, xuất Excel tạo file `.xls` dạng HTML.
  - `UC-29` & `UC-30`: Chưa ghi `audit_logs` khi thủ thư hủy đặt trước hoặc gửi nhắc nhở hàng loạt; chưa có link sang trang chi tiết sinh viên từ modal Strike (chờ UC-31).

---

## 6. Các Vấn Đề Hệ Thống Nền (Ảnh Hưởng Đa UC)

1. **Hệ thống tác vụ định kỳ (`pg_cron`) & gửi Email (`email_outbox`) chưa được cài đặt đầy đủ:**
   - Trong `PA5-Scope-Cuts.md` §2, nhóm chọn **giữ lại** các tác vụ `pg_cron` và `email_outbox`.
   - Tuy nhiên hiện tại trong toàn bộ migrations **chỉ có đúng 1 job `ttl-notifications`** (`0023`). Chưa có các job: `nightly-loans` (tính phạt đêm & chuyển `lost` sau 60 ngày), `hold-expiry` (hết hạn hold 48h & cộng strike), `payment-expiry` (hết hạn thanh toán 30p), `due-notifications`, `membership-reminders`, `pickup-warnings`, `email-outbox` dispatcher, `unverified-cleanup`, `ttl-cleanup` (xóa `chats` quá 30 ngày), và `reconcile` (đối soát bộ đếm bản sao).
   - Hệ quả: các bản ghi đã chèn vào `email_outbox` (từ `0020`, `0021`) nằm trạng thái `pending` mãi mãi và các quá hạn không tự cập nhật.
2. **Không đồng nhất mức phạt quá hạn (`5,000₫/ngày` vs `2,000₫/ngày`):**
   - Đặc tả (`UC-11`, `UC-21`, `UC-30`) và `src/shared/src/settings-defaults/index.ts` quy định **`2,000 VND/ngày`**.
   - Mã nguồn thực tế (`CirculationPage.jsx`, `FinesPage.jsx`, `FineCheckoutPage.jsx`, `QueuesPage.jsx` và SQL `0003`, `0013`, `0019`, `0020`) đang hardcode **`5,000 VND/ngày`**. Cần thống nhất lại một mức duy nhất giữa code và tài liệu.
3. **Phạm vi Realtime chưa đủ bảng:**
   - `0023` mới chỉ thêm `public.notifications` vào `supabase_realtime`. Các bảng `copies` (UC-06), `loan_items` (UC-11), `reservations` (UC-14) chưa được bật trong publication nên listener phía client không nhận được sự kiện.
4. **Hạ tầng chung chưa hoàn tất theo `PA5-Unimplemented-Features.md`:**
   - `App.jsx` vẫn import tĩnh toàn bộ trang Admin và Reader (chưa tách bundle bằng `React.lazy`/`Suspense`).
   - Ghi nhận `audit_logs` mới áp dụng cho UC-21 và UC-32, chưa phủ các thao tác ở UC-12, UC-18, UC-29, UC-30.

---

## 7. Đề Xuất Lộ Trình Hoàn Thiện Theo Thứ Tự Ưu Tiên

### Giai đoạn 1 — Sửa 8 lỗi nghiêm trọng làm hỏng luồng demo (Ưu tiên cao nhất)
1. Sửa **BUG-01 (UC-03):** Bắt sự kiện `PASSWORD_RECOVERY` trong `AuthContext`/`App.jsx` để luôn mở `ResetPasswordPage`, thêm redirect URL trong `config.toml` và thu hồi phiên khác sau khi đổi mật khẩu.
2. Sửa **BUG-02 (UC-01):** Gửi email xác thực thật sau khi tạo tài khoản trong `register-student` và chỉ cho qua `VerifyOtpPage` khi `profile.status === 'active'`.
3. Sửa **BUG-03 (UC-14):** Gắn mục **Reservations** vào điều hướng Reader (`ReaderLayout.jsx` hoặc tab con của `My Loans`) và sửa `cover_url` → `cover_path` trong `ReservationsPage.jsx`.
4. Sửa **BUG-04 (UC-32):** Parse `user_agent` và hiển thị `approximate_ip` trong `ProfilePage.jsx`.
5. Sửa **BUG-05 (UC-02):** Tạo RPC/Edge Function tra cứu email theo Student ID an toàn thay vì query `profiles` ở quyền `anon`.
6. Sửa **BUG-06 (UC-09/10):** Đọc đúng `duration_days` từng sách từ giỏ trong `rpc_checkout_cart`.
7. Sửa **BUG-07 (UC-13/18):** Kiểm tra tồn tại sách `lost` trước khi mở khóa `restricted`, đồng thời chốt `lost_resolved_at` + miễn phạt quá hạn cũ khi thanh toán `loss_fee`.
8. Sửa **BUG-08 (UC-06):** Sửa lại chuỗi UTF-8 bị lỗi font trong hàm SQL `normalize_vi_exact` bằng một migration mới.

### Giai đoạn 2 — Triển khai 5 Use Case còn trống (`MISSING`)
1. **UC-31 (`/admin/people`):** Làm trước vì mở khóa luôn phần còn thiếu của **UC-05** (bán/hoàn tiền membership tại quầy) và **UC-18** (checklist khôi phục tài khoản `restricted`).
2. **UC-27 (`/admin/dashboard` & `/admin/reports`):** Rất có giá trị khi trình bày demo cho giảng viên (KPI, biểu đồ, xuất báo cáo).
3. **UC-16 + UC-24 + UC-25:** Hoàn thiện chuỗi khép kín từ Sinh viên đề xuất sách → Thủ thư duyệt & gom lô nhập → Nhận lô nhập vào kho.

### Giai đoạn 3 — Lấp đầy phần thiếu ở các UC `PARTIAL` & hệ thống nền
1. Hoàn thiện **UC-23** (`/admin/money`: xem chi tiết/in biên lai, biên lai thủ công, đảo ngược/hoàn tiền biên lai, xuất file).
2. Bổ sung **UI hồ sơ & phiên đăng nhập cho Admin** (**UC-04**, **UC-32**) và **Edit Review** (**UC-15**).
3. Triển khai bộ **`pg_cron` jobs + worker gửi `email_outbox`**, bật Realtime cho `copies`/`loan_items`/`reservations`, và chốt thống nhất mức phạt trễ hạn (`2,000₫` hay `5,000₫/ngày`) giữa code và tài liệu.
