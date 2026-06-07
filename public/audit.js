// audit.js
import { db, auth } from "./firebase.js";
import { ref, push, set } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// Função que registra um log de auditoria
export async function registrarLog(acao, detalhes = {}) {
  const user = auth.currentUser;
  if (!user) {
    console.warn("Tentativa de log sem usuário autenticado");
    return;
  }

  const logRef = push(ref(db, "logs_auditoria"));
  await set(logRef, {
    timestamp: Date.now(),
    usuario: user.email,
    acao: acao,
    detalhes: detalhes,
    // IP e userAgent podem ser obtidos com uma API, mas vamos deixar opcional
  });
  console.log(`📝 Log registrado: ${acao}`);
}

export function exportarCSV(dados, nomeArquivo = "relatorio.csv") {
  if (!dados || !dados.length) return alert("Sem dados para exportar");
  const headers = Object.keys(dados[0]);
  const csvRows = [headers.join(",")];
  for (const row of dados) {
    const values = headers.map(h => `"${(row[h] || "").toString().replace(/"/g, '""')}"`);
    csvRows.push(values.join(","));
  }
  const blob = new Blob(["\uFEFF" + csvRows.join("\n")], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = nomeArquivo;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}