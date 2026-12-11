import { exec } from 'node:child_process';
import { createServer } from 'node:http';

createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/ping') {
    exec(`ping -c 1 ${url.searchParams.get('host')}`, (error, stdout) => {
      res.end(error ? error.message : stdout);
    });
    return;
  }
  res.statusCode = 404;
  res.end();
}).listen(3000);
