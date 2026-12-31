# Đóng góp cho Agent Monitor

Ai cũng đóng góp được, kể cả lần đầu mở PR. Việc nhỏ như sửa chữ hay báo lỗi đều được.

## Repo này công khai

Mọi issue, PR, bình luận và ảnh đều ai cũng xem được, và còn trong lịch sử kể cả khi xoá.

- Chỉ chụp màn hình với dữ liệu mẫu.
- Không đưa lên khoá, mật khẩu, nội dung phiên thật, tên khách hàng, tên dự án hay số liệu công ty.
- Không muốn lộ email trong commit: bật **Keep my email addresses private** ở https://github.com/settings/emails, rồi dùng địa chỉ `...@users.noreply.github.com` cho `git config user.email`.
- Thấy lỗ hổng bảo mật: báo riêng ở tab **Security** của repo, đừng mở issue. Lỡ đưa khoá lên: thu hồi khoá đó ngay.

## Các bước

1. Bấm **Fork** trên GitHub, rồi clone bản fork của bạn.
2. Tạo nhánh: `git checkout -b feat/ten-viec`.
3. Cài và chạy:

```bash
npm run setup
npm run start:safe   # macOS; hệ khác: npm start
```

4. Sửa, rồi kiểm:

```bash
npm run typecheck:client
npm run test:server
npm run test:client
```

5. Đẩy nhánh lên bản fork và mở PR vào `main`. Mỗi PR một việc, càng nhỏ càng dễ duyệt.

Việc lớn hoặc đổi cách hoạt động thì mở issue hỏi trước để khỏi làm phí công.

## Chưa biết làm gì?

- Lọc bảng Kanban theo ngày.
- Nối quan hệ mẹ–con cho phiên mở từ terminal.
- Sửa chữ tiếng Việt còn gượng.

Khi gửi PR, bạn đồng ý phát hành phần đóng góp theo giấy phép MIT của repo.
