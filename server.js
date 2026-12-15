const express = require('express');
const multer = require('multer');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.static(__dirname)); 

// Create folders if they don't exist
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);
if (!fs.existsSync(path.join(uploadDir, 'pics'))) fs.mkdirSync(path.join(uploadDir, 'pics'));
if (!fs.existsSync(path.join(uploadDir, 'audio'))) fs.mkdirSync(path.join(uploadDir, 'audio'));

// Configure storage
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    const type = file.mimetype.startsWith('image') ? 'pics' : 'audio';
    cb(null, path.join(uploadDir, type));
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});
const upload = multer({ storage: storage });

// Upload Route
app.post('/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).send('No file uploaded.');
  const type = req.file.mimetype.startsWith('image') ? 'pics' : 'audio';
  const fileUrl = `/uploads/${type}/${req.file.filename}`;
  res.json({ url: fileUrl });
});

app.listen(3000, () => {
  console.log('✅ Server running at http://localhost:3000');
});