# Agent Monitor

Bảng điều khiển chạy trên máy của bạn để theo dõi agent Claude Code và Codex: phiên, agent con,
sự kiện công cụ, Kanban, token và chi phí ước tính.

## Yêu cầu

- Node.js 22.22 trở lên trong nhánh 22, hoặc 24 trở lên. Node 23 bản cũ thiếu `node:sqlite`.
- macOS nếu dùng chế độ an toàn (`sandbox-exec`).

## Cài

```bash
npm run setup
```

Lệnh này cài thư viện cho server và giao diện (không chạy script cài đặt của gói bên thứ ba,
chỉ build riêng `better-sqlite3`), rồi build giao diện.

## Chạy an toàn (khuyên dùng)

```bash
npm run start:safe
```

Mở http://127.0.0.1:4820. Server chạy trong hộp cát của macOS:

- không ra được internet, không tự cài hook;
- chỉ ghi vào thư mục `data-thu/`;
- chỉ nạp phiên Claude Code sửa trong 3 ngày gần nhất (đổi bằng `SO_NGAY=7 npm run start:safe`),
  qua liên kết cứng trong `local/home/`, không chép dữ liệu. Thư mục mã nguồn phải cùng ổ đĩa với `~/.claude`;
- dừng khi ổ đĩa còn dưới 10 GB (đổi bằng `DIA_TOI_THIEU_GB=20`);
- đổi cổng bằng `DASHBOARD_PORT=4900`.

## Chạy thường

```bash
npm start
```

Server đọc trực tiếp `~/.claude`, `~/.codex` và lưu dữ liệu vào `~/.claude/agent-dashboard/`. Mặc định chỉ nghe `127.0.0.1`.
Đừng mở ra mạng ngoài khi chưa đặt `DASHBOARD_TOKEN`.

## Cài và gỡ hook

Server **không tự cài hook** khi khởi động. Chỉ cài khi bạn chạy lệnh hoặc bấm nút trong giao diện
(muốn tự cài mỗi lần khởi động thì đặt `CCAM_AUTO_HOOKS=1`).

```bash
npm run install-hooks -- --claude --dashboard-port 4820   # Claude Code
npm run install-hooks -- --codex --dashboard-port 4820    # Codex
npm run uninstall-hooks                                   # gỡ hook của bản này
```

- Khi dùng chế độ an toàn, hãy cài hook bằng lệnh trên (có `--dashboard-port`). Nút trong giao diện
  không dùng được ở chế độ này, và màn hình chào có thể vẫn báo chưa cài hook: cứ bỏ qua.
- Cả hai lệnh đều sao lưu file cấu hình (`*.agent-monitor-backup-<thời gian>`) trước khi ghi.
- Gỡ hook chỉ xoá mục trỏ tới đúng thư mục này; hook khác giữ nguyên. Hãy gỡ **trước khi** xoá
  hoặc di chuyển thư mục.
- Nếu máy đã cài hook của một bản dashboard khác thì cả hai cùng chạy và sự kiện có thể bị ghi đôi.

## Dữ liệu lưu ở đâu

| Chế độ | Nơi lưu |
|---|---|
| An toàn | `data-thu/` |
| Thường | `~/.claude/agent-dashboard/` (đổi bằng `DASHBOARD_DATA_DIR`) |

Dữ liệu gồm nội dung lệnh, tham số và kết quả công cụ của agent, **có thể chứa mật khẩu, token,
mã nguồn hoặc dữ liệu khách hàng**. Đừng gửi, commit hay đồng bộ các thư mục này (`~/.claude/agent-dashboard/`,
`data-thu/`, `local/home/`) lên đám mây. Muốn xoá sạch: tắt server rồi xoá thư mục.

## Màn "Dự án"

Xem phiên theo repo hoặc thư mục, kèm cây phiên mẹ–con. Quan hệ đọc **chỉ đọc** từ dữ liệu của app
Claude desktop (`~/Library/Application Support/Claude/claude-code-sessions/`, đổi bằng
`DASHBOARD_DESKTOP_SESSIONS_DIR`, để rỗng là tắt). Chỉ lấy thông tin phiên (tiêu đề, thời gian, PR,
tóm tắt), không lấy cấu hình MCP hay quyền, không ghi vào cơ sở dữ liệu.

Nút **Nhắn tin** mở đúng phiên đó trên claude.ai hoặc app Claude, qua Remote Control. Nút chỉ có với
phiên mở từ app Claude desktop và đã nối Remote Control. Máy phải thức và app Claude phải đang mở thì tin
mới tới phiên. Bảng này không tự gửi gì vào phiên.

## Xem trên điện thoại

Tắt mặc định. Cần [Tailscale](https://tailscale.com) trên cả máy tính và điện thoại, cùng một tài khoản.

```bash
DIEN_THOAI=1 npm run start:safe    # chạy bảng, mở thêm cổng điện thoại 4821
bash local/dien-thoai.sh bat       # cho máy trong mạng Tailscale của bạn vào cổng đó
```

1. Trên máy tính, mở http://127.0.0.1:4820, bấm **Mở trên điện thoại**.
2. Trên điện thoại, bật Tailscale, quét mã QR bằng camera rồi bấm **Ghép máy này**.
3. Trên iPhone: trong Safari, bấm Chia sẻ → **Thêm vào MH chính**. Nếu ứng dụng vừa thêm hỏi mã, tạo mã mới
   trên máy tính rồi nhập vào.

Điện thoại chỉ xem được khi máy tính đang thức và bảng đang chạy. Tắt: `bash local/dien-thoai.sh tat`.

Cổng điện thoại tách riêng khỏi cổng chính:

- chưa ghép thì mọi trang và dữ liệu trả 401 (chỉ biểu tượng và manifest là công khai); mã ghép dùng một lần, sống 5 phút, sai 5 lần là huỷ;
- chỉ xem: danh sách dự án và nội dung phiên. Chạy phiên, hook, cài đặt, xuất dữ liệu đều bị chặn;
- máy đã ghép giữ được 30 ngày, ngắt lúc nào cũng được trong cùng hộp thoại. Chỉ bản băm của khoá được lưu
  (`phone-devices.json` trong thư mục dữ liệu);
- chỉ nghe `127.0.0.1`. **Đừng dùng `tailscale funnel`** hay proxy công khai: nội dung phiên có thể chứa mật khẩu.

Dùng proxy HTTPS khác thì tự đặt `DASHBOARD_PHONE_PORT` và `DASHBOARD_PHONE_URL` (bắt buộc `https://`).

## Kiểm tra cập nhật

Tắt mặc định. Bật bằng `DASHBOARD_UPDATE_CHECK=1` (server sẽ chạy `git fetch`; không có tác dụng
trong chế độ an toàn).

## Giới hạn đã biết

- Chỉ nối được quan hệ mẹ–con giữa các phiên mở từ app Claude desktop.
- Kanban không lọc theo ngày.
- Chế độ an toàn chỉ nạp phiên Claude Code trong `~/.claude/projects`.
- Chi phí chỉ là ước tính theo bảng giá trong ứng dụng.

## Đóng góp

Ai cũng gửi PR được: xem [CONTRIBUTING.md](CONTRIBUTING.md). Repo công khai nên đừng đưa dữ liệu thật vào issue, ảnh hay PR.

## Giấy phép

Dự án này dựa trên **"Claude Code Agent Monitor"** của **Son Nguyen**, phát hành theo giấy phép MIT.
Bản này đã được rút gọn và chỉnh sửa. Toàn văn giấy phép và thông báo bản quyền gốc nằm trong
file [LICENSE](LICENSE); hãy giữ file đó khi chia sẻ tiếp.
