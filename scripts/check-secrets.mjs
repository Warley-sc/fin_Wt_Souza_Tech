// Trava de segurança: impede de montar o app se uma chave secreta (service_role / secret)
// foi parar no código ou nos arquivos .env. Roda sozinho antes do "npm run build".
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const problems = []

function jwtRole(token) {
  try {
    const part = token.split('.')[1]
    return JSON.parse(Buffer.from(part, 'base64url').toString('utf8')).role
  } catch {
    return null
  }
}

function checkText(label, text) {
  if (/service_role/i.test(text)) problems.push(`${label}: aparece "service_role".`)
  if (/sb_secret_/i.test(text)) problems.push(`${label}: aparece uma chave "sb_secret_".`)
  for (const m of text.matchAll(/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g)) {
    if (jwtRole(m[0]) === 'service_role') problems.push(`${label}: há uma chave JWT com papel service_role.`)
  }
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full)
    else if (/\.(ts|tsx|js|jsx|mjs|json|html|css)$/.test(name)) checkText(full.replace(root, ''), readFileSync(full, 'utf8'))
  }
}

walk(join(root, 'src'))
for (const name of readdirSync(root)) {
  if (name === '.env' || (name.startsWith('.env.') && name !== '.env.example')) checkText(name, readFileSync(join(root, name), 'utf8'))
}
if (existsSync(join(root, '.env.example'))) {
  const example = readFileSync(join(root, '.env.example'), 'utf8')
  for (const line of example.split('\n')) if (!line.trim().startsWith('#')) checkText('.env.example', line)
}

if (problems.length) {
  console.error('\nCHAVE SECRETA NO CÓDIGO. Build interrompido:\n - ' + problems.join('\n - '))
  console.error('\nRemova a chave e gere uma nova no Supabase (Settings > API Keys).\n')
  process.exit(1)
}
console.log('Verificação de segurança: nenhuma chave secreta encontrada.')
