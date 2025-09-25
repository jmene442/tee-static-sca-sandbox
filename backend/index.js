process.env.DD_TRACE_DEBUG = 'true';
process.env.DD_LOGS_INJECTION = 'true';
process.env.DD_TRACE_STARTUP_LOGS = 'true';
process.env.DD_TRACE_TELEMETRY_ENABLED = 'true';

require('dd-trace').init({
  logInjection: true,
  runtimeMetrics: true
});

const bunyan = require('bunyan');
const logger = bunyan.createLogger({ name: 'runtime-sca', level: 'debug' });

const express = require('express');
const path = require('path');
const { exec } = require('child_process');
const fileUpload = require('express-fileupload');
const validator = require('validator');
const serialize = require('node-serialize');
const yaml = require('js-yaml');
const fs = require('fs');

const app = express();
app.use(express.json());
app.use(fileUpload());

const PORT = process.env.PORT || 3001;

app.use(express.static(path.join(__dirname, 'public')));

// Vulnerable endpoints
//just recreating the file for the new commit

// /api/exec - Command Injection via child_process.exec
app.get('/api/exec', (req, res) => {
  const cmd = req.query.cmd;
  if (!cmd) {
    return res.status(400).send('Missing cmd query parameter');
  }
  exec(cmd, (error, stdout, stderr) => {
    if (error) {
      return res.status(500).type('text/plain').send(`${error.message}\n${stderr || ''}`);
    }
    res.type('text/plain').send(stdout || stderr || '');
  });
});

// /api/validate - ReDoS via vulnerable validator@<13.7.0
app.post('/api/validate', (req, res) => {
  const input = typeof req.body?.input === 'string' ? req.body.input : '';
  // Calling potentially vulnerable validators on attacker-controlled input
  const email = validator.isEmail(input);
  const url = validator.isURL(input);
  res.json({ email, url });
});

// /api/deserialize - Insecure Deserialization via node-serialize
app.post('/api/deserialize', (req, res) => {
  const payload = req.body && req.body.payload;
  if (typeof payload !== 'string') {
    return res.status(400).json({ error: 'payload must be a string' });
  }
  try {
    const obj = serialize.unserialize(payload);
    res.json({ ok: true, obj });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// /api/upload - Directory Traversal via express-fileupload (trusting file name)
app.post('/api/upload', (req, res) => {
  if (!req.files || !req.files.file) {
    return res.status(400).send('No file uploaded');
  }
  const uploaded = req.files.file;
  const uploadsDir = path.join(__dirname, 'uploads');
  try {
    fs.mkdirSync(uploadsDir, { recursive: true });
  } catch (e) {
    // ignore directory creation errors
  }
  // Intentionally using user-controlled file name directly (vulnerable to traversal)
  const targetPath = path.join(uploadsDir, uploaded.name);
  uploaded.mv(targetPath, (err) => {
    if (err) return res.status(500).send('Upload error: ' + err.message);
    res.json({ saved: targetPath });
  });
});

// /api/yaml - Unsafe YAML parsing via js-yaml@<3.13.1 using load()
app.post('/api/yaml', (req, res) => {
  const yamlText = typeof req.body?.yaml === 'string' ? req.body.yaml : '';
  try {
    const doc = yaml.load(yamlText);
    res.json({ parsed: doc });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// Vulnerable routes
// OLD CODE - DO NOT UNCOMMENT
// this serves as example code to explain the previous behaviour from the original runtime sandbox.
/*
app.get('/api/template', (req, res) => {
  const tpl = req.query.tpl || 'Hello <%= name %>';
  try {
    const compiled = _.template(tpl);
    const output = compiled({ name: 'World' });
    res.send(`Output: ${output}`);
  } catch (err) {
    res.status(400).send('Template Error: ' + err.message);
  }
});

app.get('/api/redirect', (req, res) => {
  const target = req.query.url;
  if (!target) return res.send('No target url provided.');
  return res.redirect(target);
});

app.get('/api/parse', (req, res) => {
  const inputArgs = req.query.input || [];
  const parsed = minimist(inputArgs);
  res.json(parsed);
});

app.get('/api/fetch', async (req, res) => {
  const url = req.query.url;
  if (!url) return res.status(400).send('URL is required');
  try {
    const response = await axios.get(url);
    res.type('text/plain').send(response.data);
  } catch (error) {
    res.status(500).send('Fetch error: ' + error.message);
  }
});
*/

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, '0.0.0.0', () => {
  logger.info(`Listening on 0.0.0.0:${PORT}`);
});
