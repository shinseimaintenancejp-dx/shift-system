# 技能実習生・特定技能シフト管理システム (Trainee & Tokutei Ginou Shift Manager)

Hệ thống Quản lý & Sắp xếp Lịch làm việc theo tuần dành cho Thực tập sinh (`技能実習生`) và Tokutei Ginou (`特定技能`), tích hợp kiểm soát định biên hiện trường (Genba) thời gian thực, tự động đồng bộ ngày nghỉ lễ Nhật Bản (`国民の祝日`), điều chuyển ca đột xuất có truy vết và kiểm soát giới hạn tăng ca theo Luật lao động Nhật Bản (`36協定`).

---

## 1. Tính năng Nổi bật

- **Giao diện 100% Tiếng Nhật Chuẩn Nghiệp vụ (`完全日本語UI`):** Thiết kế theo chuẩn SmartHR & Digital Agency Japan (hỗ trợ `tabular-nums`, Thứ 7 màu xanh, Chủ nhật & Ngày lễ `祝` màu đỏ).
- **Lưới xếp lịch không giới hạn slot/ngày (`＋ シフト枠を追加`):** Tự động ẩn các ca đã được gán cho nhân viên trong cùng ngày để chống trùng lặp, tự động lưu nháp thời gian thực (Multi-Editor Concurrency).
- **Tự động cấp tài khoản chuẩn hoá:**
  - Nhân viên (`スタッフ管理` / Import CSV): tự động sinh tài khoản với `loginId = 社員番号` (5 chữ số) và yêu cầu đổi mật khẩu ở lần đăng nhập đầu tiên.
  - Tài khoản quản lý/nghiệp vụ (`アカウント・権限管理`): tự động sinh `loginId` theo chuẩn `S` + 5 chữ số (`S00001`, `S00002`, ...).
- **Phân quyền 5 cấp độ (5段階ロール):** `スタッフ（閲覧）`, `マネージャー`, `現場担当・事務`, `シフト管理者`, `最高管理者`.
- **Kiểm soát Tăng ca & 36協定 (Saburoku):** Cảnh báo chuẩn tuần, tăng ca tuần $>15\text{h}$, tăng ca tháng ($>45\text{h}$), trung bình 2–6 tháng liên tiếp ($>80\text{h}$) và năm ($>360\text{h}$).
- **Xuất PDF A4 Nằm ngang (`A4横 PDF出力・印刷`):** Bố cục sáng, hài hoà, tối ưu hóa in ấn bảng lịch tuần trên trang A4 ngang.

---

## 2. Triển khai & Vận hành

### 2.1. Chạy trên máy Local (Development)

```bash
# 1. Tạo file biến môi trường từ mẫu
cp .env.example .env

# 2. Cài đặt thư viện & khởi tạo Prisma
npm install
npx prisma generate
npx prisma db push

# 3. Chạy Development (Port 3005)
npm run dev
```

### 2.2. Triển khai bằng Docker Container độc lập trên Server VPS (Khuyên dùng)

Hệ thống đóng gói gọn trong **1 Container duy nhất (`trainee-shift-manager-v1`)** gồm Next.js 15 + SQLite (WAL Mode), giới hạn RAM 300MB và lưu trữ bền vững tại `./data/shift-manager.db`.

```bash
# 1. Clone mã nguồn trên Server & tạo file .env
cp .env.example .env
# (Cập nhật JWT_SECRET mạnh trong file .env trên Server; Docker tự động dùng volume ./data/shift-manager.db riêng biệt)

# 2. Build và khởi chạy Container
docker compose up -d --build

# 3. Kiểm tra trạng thái & logs
docker compose ps
docker compose logs -f
```

> **Cơ chế chống ghi đè Database khi đồng bộ code từ Local lên Server:**
> - **Tách biệt đường dẫn vật lý:** Máy Local lưu DB tại `_local_workspace/db/local-dev.db` (thư mục `./data/` ở Local luôn trống), trong khi Docker trên Server lưu DB tại `./data/shift-manager.db`.
> - **Đồng bộ an toàn tuyệt đối:** Khi đẩy code cập nhật từ máy Local lên Server, chạy script chuẩn có khoá bảo vệ `/data/` và `/.env`:
>   ```bash
>   # Kiểm tra thử danh sách file sẽ đồng bộ (an toàn, chưa ghi thật):
>   bash local_tools/scripts/sync-to-server.sh user@server-ip:/duong-dan/app --dry-run
>
>   # Thực thi đồng bộ mã nguồn lên Server (bảo vệ 100% DB trên Server):
>   bash local_tools/scripts/sync-to-server.sh user@server-ip:/duong-dan/app
>   ```
>   *(Hoặc dùng `rsync -avzF` để tự động áp dụng bộ lọc bảo vệ trong `.rsync-filter`). Tuyệt đối không dùng `scp -r` chép đè thư mục `./data/` hoặc file `.db` lên Server.*

---

## 3. Tài khoản Quản trị Mặc định Ban đầu

| Vai trò | Tên hiển thị | ログインID | Mật khẩu mặc định | Ghi chú |
| :--- | :--- | :--- | :--- | :--- |
| **最高管理者** | システム最高管理者 | `admin` | `admin123` | Đổi mật khẩu ngay sau khi triển khai lên Server thực tế. |

---

## 4. Cấu trúc Thư mục Dự án

```text
├── src/
│   ├── app/                       # Next.js App Router (UI Pages & REST API Routes)
│   ├── components/                # Hệ thống UI Components tiếng Nhật
│   ├── hooks/                     # Custom Hooks đồng bộ lịch thời gian thực
│   ├── lib/                       # Auth, JWT, Prisma WAL, 36協定 Engine, CSV, Holidays
│   └── types/                     # TypeScript Domain Interfaces
├── prisma/
│   ├── schema.prisma              # Định nghĩa Database Schema SQLite
│   └── seed.ts                    # Khởi tạo cấu hình gốc & tài khoản admin
├── public/                        # Tài nguyên tĩnh Next.js
├── data/                          # Lưu trữ SQLite Database (mount volume vào Docker)
├── local_tools/                   # [Local-only] Công cụ & tài liệu tham chiếu (AI/Dev tham chiếu, không đẩy Server)
│   ├── references/                # File tài liệu, dữ liệu mẫu tham chiếu ở Local
│   └── scripts/                   # Script chạy logic độc lập có thể tái sử dụng ở Local
├── _local_workspace/              # [Local-only] File tạm, xuất 1 lần, backup dump cũ (AI không tham chiếu, không đẩy Server)
├── Dockerfile                     # Multi-stage Docker build
├── docker-compose.yml             # Cấu hình Container độc lập (Port 3005)
├── .env.example                   # Mẫu cấu hình biến môi trường
├── .gitignore                     # Danh sách loại trừ khi đẩy lên GitHub
└── .dockerignore                  # Danh sách loại trừ khi build Docker trên Server
```
