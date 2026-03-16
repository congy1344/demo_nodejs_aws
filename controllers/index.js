const SubjectModel = require("../models/subject");
const { uploadFile } = require("../services/file.service"); // Import hàm uploadFile từ file.service.js

const Controller = {};

// Hàm validatePayload kiểm tra dữ liệu đầu vào
const validatePayload = (body) => {
  // Danh sách các trường bắt buộc và thông báo lỗi tương ứng
  const rules = [
    { field: "name",     message: "Tên môn học không được để trống"  },
    { field: "type",     message: "Loại môn học không được để trống" },
    { field: "semester", message: "Học kỳ không được để trống"       },
    { field: "faculty",  message: "Khoa không được để trống"         },
  ];
  const errors = rules.filter((r) => !body[r.field]).map((r) => r.message);
  return errors.length > 0 ? errors : null;
};

Controller.get = async (req, res) => {
  try {
    const subjects = await SubjectModel.getSubjects();
    return res.render("index", { subjects }); // truyền thông tin của các subject đã lấy vào file index.ejs
  } catch (error) {
    console.log(error);
    res.status(500).send("Error getting subjects");
  }
};

Controller.getOne = async (req, res) => {
  try {
    const { id } = req.params;
    const subject = await SubjectModel.getOneSubject(id);
    if (subject) {
      return res.render("edit", { subject });
    }
    res.status(404).send("Subject not found");
  } catch (error) {
    console.log(error);
    res.status(500).send("Error getting subject");
  }
};

// method post sẽ thực hiện tạo mới một subject
Controller.post = async (req, res) => {
  const errors = validatePayload(req.body);
  if (errors) {
    return res.send(errors.join(", "));
  }
  const { name, type, semester, faculty } = req.body;
  const image = req.file;
  try {
    const imageUrl = await uploadFile(image);
    const subject = await SubjectModel.createSubject({
      name,
      type,
      semester,
      faculty,
      image: imageUrl,
    });
    console.log("Subject created", subject);
    res.redirect("/subjects");
  } catch (error) {
    console.log(error);
    res.status(500).send("Error creating subject");
  }
};

// method update sẽ thực hiện cập nhật thông tin của một subject
Controller.update = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, type, semester, faculty } = req.body;
    const image = req.file; // lấy file ảnh mới (nếu có)

    // Lấy thông tin subject hiện tại để giữ nguyên ảnh cũ nếu không upload ảnh mới
    const existingSubject = await SubjectModel.getOneSubject(id);
    if (!existingSubject) {
      return res.status(404).send("Subject not found");
    }

    // Nếu có upload ảnh mới thì dùng ảnh mới, ngược lại giữ nguyên ảnh cũ
    let imageUrl = existingSubject.image;
    if (image) {
      imageUrl = await uploadFile(image);
    }

    const updatedSubject = await SubjectModel.updateSubject(id, {
      name,
      type,
      semester,
      faculty,
      image: imageUrl,
    });

    console.log("Subject updated", updatedSubject);
    res.redirect("/subjects"); // sau khi cập nhật thành công thì chuyển hướng về trang danh sách
  } catch (error) {
    console.log(error);
    res.status(500).send("Error updating subject");
  }
};

// method delete sẽ thực hiện xoá một subject
Controller.delete = async (req, res) => {
  try {
    const { id } = req.params;

    // Lấy thông tin subject trước khi xoá để có được name (sort key)
    const subject = await SubjectModel.getOneSubject(id);
    if (!subject) {
      return res.status(404).send("Subject not found");
    }

    await SubjectModel.deleteSubject(id, subject.name);
    console.log("Subject deleted", id);
    res.redirect("/subjects"); // sau khi xoá thành công thì chuyển hướng về trang danh sách
  } catch (error) {
    console.log(error);
    res.status(500).send("Error deleting subject");
  }
};

module.exports = Controller;
