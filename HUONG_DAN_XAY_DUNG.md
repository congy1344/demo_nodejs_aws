# Hướng Dẫn Xây Dựng Dự Án Demo1 Từ Đầu

Dự án này là một ứng dụng web quản lý môn học (Subject), sử dụng **Node.js + Express** làm backend, **EJS** làm template engine, **AWS DynamoDB** để lưu dữ liệu, và **AWS S3 + CloudFront** để lưu trữ file ảnh. Giao diện render phía server (Server-Side Rendering).

---

## Tổng Quan Kiến Trúc

```
Request từ trình duyệt
    ↓
index.js (Entry point / Server)
    ↓
routes/index.js (Router gốc)
    ↓
routes/subject.route.js (Router chi tiết cho /subjects)
    ↓
middleware/upload.js (Xử lý upload file trước khi vào controller)
    ↓
controllers/index.js (Xử lý logic nghiệp vụ)
    ↓
models/subject.js (Thao tác với DynamoDB)
    ↓
services/file.service.js (Upload file lên S3)
    ↓
utils/aws-helper.js (Kết nối AWS SDK)
    ↓
views/*.ejs (Render HTML trả về trình duyệt)
```

---

## Các Bước Xây Dựng

### Bước 1: Khởi Tạo Dự Án

```bash
mkdir demo1
cd demo1
npm init -y
```

Cài đặt các thư viện cần thiết:

```bash
npm install express ejs dotenv aws-sdk multer uuid body-parser express-session
npm install nodemon --save-dev
```

Sau đó chỉnh `package.json` thêm script chạy app:

```json
"scripts": {
    "start": "nodemon index.js"
}
```

---

### Bước 2: Tạo File Cấu Hình Môi Trường

**File: `.env`**

Đây là file chứa các thông tin nhạy cảm (không được commit lên git). Cần có **trước** khi viết bất kỳ code nào kết nối AWS.

```env
REGION=ap-southeast-1
ACCESS_KEY_ID=<IAM_Access_Key_ID_của_bạn>
SECRET_ACCESS_KEY=<IAM_Secret_Access_Key_của_bạn>
CLOUDFRONT_URL=<CloudFront_Distribution_URL>
PORT=3000
BUCKET_NAME=<Tên_S3_Bucket_của_bạn>
```

> **Lưu ý:** Tạo file `.gitignore` và thêm `.env` vào để không bị lộ thông tin nhạy cảm.

---

### Bước 3: Thiết Lập AWS (Trên Console AWS)

Làm các bước này **trên AWS Console** trước khi viết code:

1. **Tạo IAM User** với quyền `AmazonDynamoDBFullAccess` và `AmazonS3FullAccess`. Lưu lại `Access Key ID` và `Secret Access Key`.
2. **Tạo DynamoDB Table** tên `Subject`:
   - Partition Key: `id` (String)
   - Sort Key: `name` (String)

   > ⚙️ **NẾU ĐỔI TÊN TABLE / KEY:** Ghi lại tên bạn đặt, vì bạn sẽ phải sửa đồng bộ ở 2 nơi:
   > - `models/subject.js` → biến `tableName` và các object `Key`
   > - Partition Key và Sort Key mới phải khớp chính xác với những gì bạn khai báo trong `Key: { ... }` của `update` và `delete`
3. **Tạo S3 Bucket** với tên phù hợp (VD: `hcy-s3-dynamo-cloudfront`), tắt "Block Public Access".
4. **Tạo CloudFront Distribution** trỏ tới S3 Bucket đó, lấy domain URL điền vào `.env`.

---

### Bước 4: Tạo Utility Kết Nối AWS

**File: `utils/aws-helper.js`**

Đây là file **nền tảng**, cần viết sớm nhất vì `models` và `services` đều phụ thuộc vào nó.

```javascript
require("dotenv").config();
const AWS = require("aws-sdk");

// Cấu hình AWS SDK với thông tin từ .env
AWS.config.update({
  region: process.env.REGION,
  accessKeyId: process.env.ACCESS_KEY_ID,
  secretAccessKey: process.env.SECRET_ACCESS_KEY,
});

const s3 = new AWS.S3();                          // Khởi tạo S3 client
const dynamodb = new AWS.DynamoDB.DocumentClient(); // Khởi tạo DynamoDB client

module.exports = { s3, dynamodb };
```

**Tại sao viết trước?** Vì `models/subject.js` cần `dynamodb` và `services/file.service.js` cần `s3`. Nếu không có file này, hai file kia không chạy được.

---

### Bước 5: Tạo Service Upload File

**File: `services/file.service.js`**

Service này đảm nhiệm việc upload ảnh lên **AWS S3** và trả về URL truy cập qua **CloudFront**.

```javascript
require("dotenv").config();
const { s3 } = require("../utils/aws-helper");

const randomString = (numberCharacter) =>
  Math.random().toString(36).substring(2, numberCharacter + 2);

// Danh sách loại file được phép upload
const FILE_TYPE_MATCH = [
  "image/png", "image/jpeg", "image/jpg", "image/gif",
  "video/mp3",  "video/mp4",
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "application/vnd.rar", "application/zip",
];

const uploadFile = async (file) => {
  // Tạo tên file ngẫu nhiên để tránh trùng
  const filePath = `${randomString(4)}-${Date.now()}-${file?.originalname}`;

  if (!FILE_TYPE_MATCH.includes(file.mimetype)) {
    throw new Error(`${file?.originalname} is invalid!`);
  }

  const uploadParams = {
    Bucket: process.env.BUCKET_NAME,
    Body: file?.buffer,      // Dữ liệu file từ multer memoryStorage
    Key: filePath,
    ContentType: file?.mimetype,
  };

  try {
    const data = await s3.upload(uploadParams).promise();
    // Trả về URL CloudFront (nhanh hơn S3 trực tiếp)
    return `${process.env.CLOUDFRONT_URL}${data.Key}`;
  } catch (err) {
    throw new Error("Upload file to AWS S3 failed");
  }
};

module.exports = { uploadFile };
```

---

### Bước 6: Tạo Middleware Xử Lý Upload

**File: `middleware/upload.js`**

Middleware này dùng **Multer** để parse form multipart (form có file), lưu file vào bộ nhớ RAM thay vì disk để dễ dàng chuyển sang S3.

```javascript
const multer = require("multer");

const upload = multer({
  storage: multer.memoryStorage(), // Lưu vào RAM, không phải disk
  limits: {
    fileSize: 1024 * 1024 * 5, // Tối đa 5MB
  },
}).single("image"); // Chỉ nhận 1 file, field name là "image"

module.exports = upload;
```

**Lưu ý:** Tên `"image"` phải khớp với `name="image"` trong thẻ `<input type="file">` của HTML form.

---

### Bước 7: Tạo Model Thao Tác Với DynamoDB

**File: `models/subject.js`**

Model chứa toàn bộ logic CRUD với DynamoDB. Đây là lớp **duy nhất** được phép gọi trực tiếp vào database.

```javascript
const { dynamodb } = require("../utils/aws-helper");
const { v4: uuidv4 } = require("uuid");

// ⚙️ THAY ĐỔI NẾU CẦN: Đổi "Subject" thành đúng tên table bạn tạo trên AWS DynamoDB Console.
// Tên phải khớp CHÍNH XÁC (phân biệt hoa thường) với tên table trên AWS.
const tableName = "Subject";

const SubjectModel = {

  // CREATE – Thêm môn học mới
  createSubject: async (subjectData) => {
    const subjectId = uuidv4(); // Tạo ID duy nhất
    const params = {
      TableName: tableName,
      // Item sẽ tự nhận toàn bộ trường từ subjectData được truyền vào.
      // ⚙️ THAY ĐỔI NẾU CẦN: Trường "id" bên dưới là Partition Key.
      //   Nếu Partition Key của bạn có tên khác (VD: "subjectId", "maMon"),
      //   hãy đổi "id" thành tên đó ở ĐÂY, và đổi tương tự ở tất cả các
      //   chỗ xuất hiện "id" trong file này.
      Item: { id: subjectId, ...subjectData },
    };
    await dynamodb.put(params).promise();
    return { id: subjectId, ...subjectData };
  },

  // READ ALL – Lấy tất cả môn học (scan không cần điều kiện key, không cần sửa)
  getSubjects: async () => {
    const params = { TableName: tableName };
    const subjects = await dynamodb.scan(params).promise();
    return subjects.Items;
  },

  // READ ONE – Lấy 1 môn học theo id
  getOneSubject: async (subjectId) => {
    const params = {
      TableName: tableName,
      // ⚙️ THAY ĐỔI NẾU CẦN: Nếu Partition Key của bạn không phải là "id",
      //   hãy đổi "id" thành tên Partition Key thực tế ở 2 chỗ dưới đây.
      KeyConditionExpression: "id = :id",          // ← đổi "id" (tên attribute)
      ExpressionAttributeValues: { ":id": subjectId }, // ← đổi ":id" (alias, thường giữ nguyên cho dễ đọc)
    };
    const data = await dynamodb.query(params).promise();
    return data.Items[0];
  },

  // UPDATE – Cập nhật môn học
  updateSubject: async (subjectId, subjectData) => {
    const params = {
      TableName: tableName,
      // ⚙️ THAY ĐỔI NẾU CẦN – Key (bắt buộc phải có đủ cả Partition Key lẫn Sort Key):
      //   - Nếu Partition Key không phải "id"  → đổi tên "id" ở đây
      //   - Nếu Sort Key không phải "name"     → đổi tên "name" ở đây
      //   - Nếu table KHÔNG có Sort Key        → xoá dòng "name: subjectData.name" đi
      Key: { id: subjectId, name: subjectData.name },

      // ⚙️ THAY ĐỔI NẾU CẦN – UpdateExpression liệt kê các trường SẼ được cập nhật:
      //   Cú pháp: "set #alias1 = :val1, #alias2 = :val2, ..."
      //   Thêm/bớt trường tương ứng ở đây, ExpressionAttributeNames và ExpressionAttributeValues.
      //   Lưu ý: "type", "name", "status" là từ khoá dành riêng của DynamoDB,
      //   phải dùng alias #t, #n, #s thay vì viết thẳng tên trường.
      UpdateExpression: "set #t = :type, #s = :semester, #f = :faculty, #i = :image",

      // ⚙️ THAY ĐỔI NẾU CẦN – ExpressionAttributeNames: ánh xạ alias → tên trường thực trong DynamoDB.
      //   Nếu bạn đổi tên trường (VD: "type" → "loaiMon"), hãy sửa phần giá trị (bên phải dấu :).
      //   Nếu bạn đổi số lượng trường, thêm/bớt dòng tương ứng.
      ExpressionAttributeNames: {
        "#t": "type",      // ← đổi "type" nếu tên trường trong DynamoDB khác
        "#s": "semester",  // ← đổi "semester" nếu tên trường trong DynamoDB khác
        "#f": "faculty",   // ← đổi "faculty" nếu tên trường trong DynamoDB khác
        "#i": "image",     // ← đổi "image" nếu tên trường trong DynamoDB khác
      },

      // ⚙️ THAY ĐỔI NẾU CẦN – ExpressionAttributeValues: giá trị thực tế ghi vào DynamoDB.
      //   Khoá (VD: ":type") là alias tự đặt, dùng trong UpdateExpression.
      //   Giá trị (VD: subjectData.type) phải khớp với tên trường bạn destructure từ req.body
      //   trong controller (Bước 8).
      ExpressionAttributeValues: {
        ":type":     subjectData.type,     // ← đổi .type nếu tên khác
        ":semester": subjectData.semester, // ← đổi .semester nếu tên khác
        ":faculty":  subjectData.faculty,  // ← đổi .faculty nếu tên khác
        ":image":    subjectData.image,    // ← đổi .image nếu tên khác (hoặc xoá nếu không có trường ảnh)
      },
      ReturnValues: "ALL_NEW",
    };
    const result = await dynamodb.update(params).promise();
    return result.Attributes;
  },

  // DELETE – Xoá môn học
  deleteSubject: async (subjectId, name) => {
    const params = {
      TableName: tableName,
      // ⚙️ THAY ĐỔI NẾU CẦN – Key phải có đủ Partition Key + Sort Key (nếu có):
      //   - Đổi "id" nếu Partition Key của bạn có tên khác
      //   - Đổi "name" nếu Sort Key của bạn có tên khác
      //   - Nếu table KHÔNG có Sort Key → xoá dòng "name" đi, và sửa lời gọi hàm
      //     tại controller (Bước 8): deleteSubject(id, subject.name) → deleteSubject(id)
      Key: { id: subjectId, name },
    };
    await dynamodb.delete(params).promise();
    return { id: subjectId };
  },
};

module.exports = SubjectModel;
```

**Lưu ý quan trọng về DynamoDB:** Vì table `Subject` có **cả Partition Key (`id`) lẫn Sort Key (`name`)**, mọi thao tác `update` và `delete` đều **bắt buộc truyền cả hai key**.

> ⚙️ **Nếu table của bạn chỉ có Partition Key (không có Sort Key):** Xoá tham số thứ hai (`name`) khỏi `deleteSubject` và xoá `name: subjectData.name` khỏi `Key` của `updateSubject`. Đồng thời sửa lời gọi tương ứng trong `controllers/index.js`.

---

### Bước 8: Tạo Controller Xử Lý Logic

**File: `controllers/index.js`**

Controller nhận request từ route, gọi Model lấy/ghi dữ liệu, sau đó render view hoặc redirect.

```javascript
const SubjectModel = require("../models/subject");
const { uploadFile } = require("../services/file.service");

const Controller = {};

// Hàm kiểm tra dữ liệu đầu vào
// ⚙️ THAY ĐỔI NẾU CẦN: Mỗi { field, message } tương ứng với 1 trường bắt buộc.
//   - "field" phải khớp với thuộc tính name="..." của thẻ <input> trong form HTML (views/*.ejs)
//     VÀ cũng là tên trường bạn destructure từ req.body bên dưới.
//   - Thêm/bớt phần tử trong mảng rules nếu bạn thêm/bớt trường bắt buộc.
const validatePayload = (body) => {
  const rules = [
    { field: "name",     message: "Tên môn học không được để trống"  }, // ← đổi "name" nếu input HTML dùng tên khác
    { field: "type",     message: "Loại môn học không được để trống" }, // ← đổi "type"
    { field: "semester", message: "Học kỳ không được để trống"       }, // ← đổi "semester"
    { field: "faculty",  message: "Khoa không được để trống"         }, // ← đổi "faculty"
  ];
  const errors = rules.filter((r) => !body[r.field]).map((r) => r.message);
  return errors.length > 0 ? errors : null;
};

// GET /subjects – Hiển thị danh sách môn học
Controller.get = async (req, res) => {
  try {
    const subjects = await SubjectModel.getSubjects();
    return res.render("index", { subjects });
  } catch (error) {
    res.status(500).send("Error getting subjects");
  }
};

// GET /subjects/:id – Hiển thị form sửa môn học
Controller.getOne = async (req, res) => {
  try {
    const { id } = req.params;
    const subject = await SubjectModel.getOneSubject(id);
    if (subject) return res.render("edit", { subject });
    res.status(404).send("Subject not found");
  } catch (error) {
    res.status(500).send("Error getting subject");
  }
};

// POST /subjects – Tạo mới môn học
Controller.post = async (req, res) => {
  const errors = validatePayload(req.body);
  if (errors) return res.send(errors.join(", "));

  // ⚙️ THAY ĐỔI NẾU CẦN: Destructure đúng tên các trường gửi lên từ form HTML.
  //   Tên biến bên trái (name, type, semester, faculty) phải khớp với name="..."
  //   của các thẻ <input> trong views/index.ejs.
  //   Nếu bạn đổi tên hoặc thêm trường, hãy cập nhật cả object truyền vào createSubject()
  //   và tên attribute tương ứng trong models/subject.js.
  const { name, type, semester, faculty } = req.body; // ← đổi nếu tên input HTML khác
  const image = req.file; // ← req.file chỉ có giá trị nếu middleware upload.js chạy trước
  try {
    const imageUrl = await uploadFile(image);
    // ⚙️ THAY ĐỔI NẾU CẦN: Các key trong object này (name, type, semester, faculty, image)
    //   sẽ trở thành tên attribute được lưu vào DynamoDB.
    //   Phải khớp với tên attribute trong ExpressionAttributeNames của models/subject.js.
    await SubjectModel.createSubject({ name, type, semester, faculty, image: imageUrl });
    res.redirect("/subjects");
  } catch (error) {
    res.status(500).send("Error creating subject");
  }
};

// POST /subjects/update/:id – Cập nhật môn học
Controller.update = async (req, res) => {
  try {
    // ⚙️ THAY ĐỔI NẾU CẦN: "id" ở đây là tên param trên URL (/subjects/update/:id).
    //   Nếu bạn đổi tên param trong routes/subject.route.js thành :subjectId
    //   thì đổi req.params.id → req.params.subjectId.
    const { id } = req.params;

    // ⚙️ THAY ĐỔI NẾU CẦN: Giống Controller.post ở trên,
    //   đổi tên biến nếu thẻ <input> trong views/edit.ejs dùng tên khác.
    const { name, type, semester, faculty } = req.body; // ← đổi nếu tên input HTML khác
    const image = req.file;

    // Lấy subject hiện tại để giữ ảnh cũ nếu không upload ảnh mới
    const existingSubject = await SubjectModel.getOneSubject(id);
    if (!existingSubject) return res.status(404).send("Subject not found");

    // ⚙️ THAY ĐỔI NẾU CẦN: "existingSubject.image" là tên trường ảnh trong DynamoDB.
    //   Nếu trường ảnh của bạn tên khác (VD: "imageUrl", "photo"), đổi .image thành tên đó.
    let imageUrl = existingSubject.image; // ← đổi .image nếu tên attribute DynamoDB khác
    if (image) imageUrl = await uploadFile(image);

    // ⚙️ THAY ĐỔI NẾU CẦN: Object truyền vào updateSubject() phải chứa:
    //   1. Tên Sort Key (ở đây là "name") – để model xác định đúng Key cần update.
    //   2. Tất cả các trường cần cập nhật (khớp với ExpressionAttributeValues trong model).
    await SubjectModel.updateSubject(id, { name, type, semester, faculty, image: imageUrl });
    res.redirect("/subjects");
  } catch (error) {
    res.status(500).send("Error updating subject");
  }
};

// POST /subjects/delete/:id – Xoá môn học
Controller.delete = async (req, res) => {
  try {
    const { id } = req.params;
    const subject = await SubjectModel.getOneSubject(id);
    if (!subject) return res.status(404).send("Subject not found");

    // ⚙️ THAY ĐỔI NẾU CẦN:
    //   - subject.name: là giá trị Sort Key lấy từ DynamoDB để truyền vào deleteSubject().
    //     Nếu Sort Key của bạn không phải "name" (VD: "maMon"), đổi thành subject.maMon.
    //   - Nếu table KHÔNG có Sort Key, xoá tham số thứ hai:
    //     deleteSubject(id, subject.name) → deleteSubject(id)
    //     Và sửa hàm deleteSubject() trong models/subject.js cho tương ứng.
    await SubjectModel.deleteSubject(id, subject.name); // ← đổi subject.name nếu Sort Key khác
    res.redirect("/subjects");
  } catch (error) {
    res.status(500).send("Error deleting subject");
  }
};

module.exports = Controller;
```

---

### Bước 9: Tạo Route Cho Subject

**File: `routes/subject.route.js`**

Định nghĩa các đường dẫn URL cho resource `subjects` và gắn middleware + controller tương ứng.

```javascript
const express = require("express");
const router = express.Router();
const upload = require("../middleware/upload");
const subjectController = require("../controllers");

router.get("/",           subjectController.get);           // Xem danh sách
router.get("/:id",        subjectController.getOne);        // Xem form sửa
router.post("/",   upload, subjectController.post);         // Tạo mới
router.post("/update/:id", upload, subjectController.update); // Cập nhật
router.post("/delete/:id",        subjectController.delete);  // Xoá

module.exports = router;
```

> **Tại sao dùng `POST` thay vì `PUT`/`DELETE`?** Vì HTML form thuần chỉ hỗ trợ `GET` và `POST`. Không dùng JavaScript fetch/axios nên phải workaround bằng `POST /update/:id` và `POST /delete/:id`.

---

### Bước 10: Tạo Router Gốc

**File: `routes/index.js`**

Router gốc tập hợp tất cả các sub-router, giúp `index.js` chỉ cần `require` một chỗ duy nhất.

```javascript
const express = require("express");
const app = express();

const subjectRoute = require("./subject.route");

app.use("/subjects", subjectRoute); // Gắn tất cả route /subjects vào đây

module.exports = app;
```

---

### Bước 11: Tạo Views (Giao Diện)

#### File: `views/index.css`

CSS tùy chỉnh cho giao diện (ngoài Bootstrap).

```css
/* Ví dụ cơ bản */
body { font-family: Arial, sans-serif; }
.content { max-width: 1200px; margin: 0 auto; padding: 20px; }
```

#### File: `views/index.ejs`

Trang chính: hiển thị **form thêm môn học** và **bảng danh sách** môn học.

```html
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <link rel="stylesheet" href="https://stackpath.bootstrapcdn.com/bootstrap/4.5.2/css/bootstrap.min.css" />
  <link rel="stylesheet" href="./index.css" />
  <title>Quản lý Môn học</title>
</head>
<body>
  <div class="content">
    <h1>Quản lý Môn học</h1>

    <!-- Form thêm môn học mới -->
    <!--
      ⚙️ THAY ĐỔI NẾU CẦN – thuộc tính name="..." của mỗi input:
        - Giá trị name="..." phải khớp với tên biến bạn destructure trong Controller.post
          tại controllers/index.js: const { name, type, semester, faculty } = req.body;
        - Ví dụ: nếu đổi thành name="tenMon", thì controller phải đổi thành
          const { tenMon, ... } = req.body và truyền { tenMon, ... } vào createSubject().
        - Trường type="file" phải có name="image" khớp với .single("image") trong middleware/upload.js.
    -->
    <form action="/subjects" method="POST" enctype="multipart/form-data">
      <input class="form-control" type="text"  name="name"     placeholder="Tên môn học"  required /><br/><!-- ← đổi name nếu cần -->
      <input class="form-control" type="text"  name="type"     placeholder="Loại môn học" required /><br/><!-- ← đổi name nếu cần -->
      <input class="form-control" type="text"  name="semester" placeholder="Học kỳ"       required /><br/><!-- ← đổi name nếu cần -->
      <input class="form-control" type="text"  name="faculty"  placeholder="Khoa"         required /><br/><!-- ← đổi name nếu cần -->
      <input class="form-control" type="file"  name="image"                               required /><br/><!-- ← phải khớp với .single("image") trong upload.js -->
      <button type="submit" class="btn btn-primary">Thêm môn học</button>
    </form>

    <h2>Danh sách môn học</h2>
    <table class="table">
      <thead>
        <tr><th>Id</th><th>Tên</th><th>Loại</th><th>Học kỳ</th><th>Khoa</th><th>Ảnh</th><th>Actions</th></tr>
      </thead>
      <tbody>
        <%
          /*
           * ⚙️ THAY ĐỔI NẾU CẦN – subject.xxx bên dưới:
           *   Tên sau dấu chấm (VD: subject.name, subject.type) phải khớp với
           *   tên attribute thực tế được lưu trong DynamoDB.
           *   Nếu attribute DynamoDB của bạn là "tenMon" thay vì "name",
           *   thì phải viết subject.tenMon.
           *
           *   subject.id → Partition Key (đổi nếu Partition Key tên khác)
           */
        %>
        <% if (subjects.length) { subjects.forEach(function(subject) { %>
        <tr>
          <td><%= subject.id %></td>           <%-- ← Partition Key, đổi nếu tên khác --%>
          <td><%= subject.name %></td>         <%-- ← đổi .name nếu tên attribute DynamoDB khác --%>
          <td><%= subject.type %></td>         <%-- ← đổi .type --%>
          <td><%= subject.semester %></td>     <%-- ← đổi .semester --%>
          <td><%= subject.faculty %></td>      <%-- ← đổi .faculty --%>
          <td><img src="<%= subject.image %>" width="80" height="80" /></td> <%-- ← đổi .image --%>
          <td>
            <a href="/subjects/<%= subject.id %>" class="btn btn-primary">Edit</a>
            <form action="/subjects/delete/<%= subject.id %>" method="POST" style="display:inline">
              <button type="submit" class="btn btn-danger">Delete</button>
            </form>
          </td>
        </tr>
        <% }); } else { %>
        <tr><td colspan="7">Không có môn học nào</td></tr>
        <% } %>
      </tbody>
    </table>
  </div>
</body>
</html>
```

#### File: `views/edit.ejs`

Trang chỉnh sửa môn học, hiển thị form điền sẵn dữ liệu cũ.

```html
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <title>Sửa môn học</title>
</head>
<body>
  <h1>Sửa môn học</h1>

  <!--
    ⚙️ THAY ĐỔI NẾU CẦN trong form này:
      1. name="..." của input → phải khớp với tên biến destructure trong Controller.update
         (controllers/index.js): const { name, type, semester, faculty } = req.body
      2. value="<%= subject.xxx %>" → xxx là tên attribute trong DynamoDB,
         phải khớp với dữ liệu trả về từ getOneSubject().
      3. subject.id trong action URL → là Partition Key, đổi nếu tên khác.
  -->
  <!-- Form cập nhật, action trỏ đến POST /subjects/update/:id -->
  <form action="/subjects/update/<%= subject.id %>" method="POST" enctype="multipart/form-data">
    <input type="text" name="name"     value="<%= subject.name     %>" required /><br/><!-- ← đổi name + .name -->
    <input type="text" name="type"     value="<%= subject.type     %>" required /><br/><!-- ← đổi name + .type -->
    <input type="text" name="semester" value="<%= subject.semester %>" required /><br/><!-- ← đổi name + .semester -->
    <input type="text" name="faculty"  value="<%= subject.faculty  %>" required /><br/><!-- ← đổi name + .faculty -->
    <% if (subject.image) { %><img src="<%= subject.image %>" width="80" /><br/><% } %><!-- ← đổi .image -->
    <input type="file" name="image" /><br/><!-- ← phải khớp với .single("image") trong upload.js -->
    <button type="submit">Lưu</button>
    <a href="/subjects">Huỷ</a>
  </form>

  <!-- Form xoá -->
  <form action="/subjects/delete/<%= subject.id %>" method="POST"
        onsubmit="return confirm('Xoá môn học này?')">
    <button type="submit">Xoá môn học</button>
  </form>
</body>
</html>
```

---

### Bước 12: Tạo Entry Point (Server)

**File: `index.js`** ← Viết **sau cùng** vì nó `require` tất cả các module khác.

```javascript
const express = require("express");
const app = express();

// Parse body từ form HTML
app.use(express.json({ extended: false }));
app.use(express.urlencoded({ extended: true }));

// Phục vụ file tĩnh (CSS, ảnh...) từ thư mục views
app.use(express.static("./views"));

// Cấu hình view engine EJS
app.set("view engine", "ejs");
app.set("views", "./views");

// Mount router chính
app.use("/", require("./routes/index"));

app.listen(3000, () => {
  console.log("Server is running at http://localhost:3000/subjects");
});
```

---

## Tóm Tắt Thứ Tự Tạo File

| # | File | Lý do viết thời điểm này |
|---|------|--------------------------|
| 1 | `.env` | Config bí mật, cần có trước khi kết nối AWS |
| 2 | `package.json` | Cấu hình project và scripts |
| 3 | `utils/aws-helper.js` | Kết nối AWS – nền tảng cho model & service |
| 4 | `services/file.service.js` | Phụ thuộc vào `aws-helper` |
| 5 | `middleware/upload.js` | Xử lý file trước khi vào controller |
| 6 | `models/subject.js` | Phụ thuộc vào `aws-helper` |
| 7 | `controllers/index.js` | Phụ thuộc vào `model` và `service` |
| 8 | `routes/subject.route.js` | Phụ thuộc vào `controller` và `middleware` |
| 9 | `routes/index.js` | Phụ thuộc vào `subject.route` |
| 10 | `views/index.css` | CSS tĩnh, độc lập |
| 11 | `views/index.ejs` | Giao diện danh sách & form thêm |
| 12 | `views/edit.ejs` | Giao diện form sửa |
| 13 | `index.js` | Entry point, `require` tất cả module trên |

---

## Cách Chạy Dự Án

```bash
npm start
# Mở trình duyệt tại: http://localhost:3000/subjects
```

---

## Sơ Đồ Luồng Xử Lý Request

```
[Trình duyệt]
    │
    │  GET /subjects
    ▼
[index.js] → [routes/index.js] → [routes/subject.route.js]
    │
    │  (không có file) → middleware/upload.js bỏ qua
    ▼
[controllers/index.js].get()
    │
    ▼
[models/subject.js].getSubjects()  →  AWS DynamoDB (scan table "Subject")
    │
    │  subjects = [{id, name, type, semester, faculty, image}, ...]
    ▼
res.render("index", { subjects })  →  [views/index.ejs]
    │
    ▼
[Trình duyệt] nhận HTML + hiển thị bảng danh sách
```

```
[Trình duyệt]
    │
    │  POST /subjects (form submit có file ảnh)
    ▼
[middleware/upload.js]  ←  multer parse multipart, đặt file vào req.file
    │
    ▼
[controllers/index.js].post()
    │  ├─ validatePayload() – kiểm tra các trường bắt buộc
    │  ├─ uploadFile(req.file) → [services/file.service.js] → AWS S3 → trả về URL
    │  └─ createSubject()   → [models/subject.js] → AWS DynamoDB
    ▼
res.redirect("/subjects")
```
