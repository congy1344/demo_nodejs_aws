const express = require("express"); 
const router = express.Router();
const upload = require("../middleware/upload");
const subjectController = require("../controllers"); 

router.get("/", subjectController.get);
router.get("/:id", subjectController.getOne);
router.post("/", upload, subjectController.post);         // Tạo mới một subject
router.post("/update/:id", upload, subjectController.update); // Cập nhật một subject theo id
router.post("/delete/:id", subjectController.delete);     // Xoá một subject theo id

module.exports = router;
