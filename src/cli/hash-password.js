const readline = require('node:readline');
const { hashPassword } = require('../main/auth');

function readPasswordFromStdin() {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => {
        data += chunk;
      });
      process.stdin.on('end', () => resolve(data.replace(/\r?\n$/, '')));
      process.stdin.on('error', reject);
      return;
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    rl._writeToOutput = function writeMasked(stringToWrite) {
      if (rl.stdoutMuted) {
        if (stringToWrite === '\r\n' || stringToWrite === '\n') {
          rl.output.write(stringToWrite);
        }
        return;
      }
      rl.output.write(stringToWrite);
    };

    rl.stdoutMuted = false;
    rl.question('Digite a nova senha administrativa (minimo 6 caracteres): ', (answer) => {
      rl.stdoutMuted = false;
      rl.output.write('\n');
      rl.close();
      resolve(answer);
    });
    rl.stdoutMuted = true;
  });
}

async function main() {
  const password = await readPasswordFromStdin();
  if (!password || password.length < 6) {
    console.error('Erro: a senha administrativa deve ter pelo menos 6 caracteres.');
    process.exitCode = 1;
    return;
  }

  const hash = hashPassword(password);
  console.log('\nHash gerado com sucesso (nao compartilhe em repositorios):');
  console.log(hash);
  console.log('\nUse este valor em APPETITO_TOTEM_ADMIN_PASSWORD_HASH ou em "adminPasswordHash" no config.json.');
}

main().catch((err) => {
  console.error('Falha ao gerar hash:', err.message);
  process.exitCode = 1;
});
