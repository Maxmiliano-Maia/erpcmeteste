// presenca.js - Sistema de presença para todas as páginas
import { auth, db } from "./firebase.js";
import { ref, set, update, onDisconnect, onValue } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

let currentUserUid = null;
let currentUserEmail = null;
let presenceRef = null;
let intervalId = null;
let isInitialized = false;

export async function iniciarPresencaGlobal(uid, email) {
  if (!uid || !email) {
    console.warn("⚠️ Presença: uid ou email não fornecidos");
    return;
  }
  
  if (isInitialized && currentUserUid === uid) {
    console.log("📡 Presença já inicializada para este usuário");
    return;
  }
  
  console.log(`🟢 Iniciando presença para: ${email} (${uid})`);
  
  currentUserUid = uid;
  currentUserEmail = email;
  
  presenceRef = ref(db, `presenca/${uid}`);
  
  // 🔥 CONFIGURAR DESCONEXÃO AUTOMÁTICA (FALHA DE REDE/FECHAR ABA)
  await onDisconnect(presenceRef).set({
    uid: uid,
    email: email,
    status: "offline",
    ultimaAtividade: Date.now(),
    ultimaAtualizacao: new Date().toLocaleString("pt-BR")
  });
  
  // Atualizar presença imediatamente
  await atualizarPresencaGlobal();
  
  // Atualizar a cada 20 segundos (mais frequente)
  if (intervalId) clearInterval(intervalId);
  intervalId = setInterval(() => {
    atualizarPresencaGlobal();
  }, 20000);
  
  isInitialized = true;
}

async function atualizarPresencaGlobal() {
  if (!currentUserUid || !presenceRef) return;
  
  try {
    await set(presenceRef, {
      uid: currentUserUid,
      email: currentUserEmail,
      ultimaAtividade: Date.now(),
      status: "online",
      ultimaAtualizacao: new Date().toLocaleString("pt-BR")
    });
  } catch (error) {
    console.warn("⚠️ Erro ao atualizar presença:", error.message);
  }
}

// 🔥 FUNÇÃO RÁPIDA PARA MARCAR OFFLINE IMEDIATAMENTE (LOGOUT)
export async function marcarOfflineInstantaneo(uid, email) {
  if (!uid) return;
  
  console.log(`🟡 Marcando offline imediato para: ${email}`);
  
  // Parar o intervalo de atualização
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  
  try {
    const presenceLogoutRef = ref(db, `presenca/${uid}`);
    
    // Marcar como offline
    await update(presenceLogoutRef, {
      status: "offline",
      ultimaAtividade: Date.now(),
      ultimaAtualizacao: new Date().toLocaleString("pt-BR")
    });
    
    console.log(`🔴 Usuário marcado como OFFLINE: ${email}`);
    
    // Aguardar um momento para garantir que o Firebase processou
    await new Promise(resolve => setTimeout(resolve, 200));
    
    // Remover o listener de desconexão
    try {
      await onDisconnect(presenceLogoutRef).cancel();
    } catch(e) {}
    
  } catch(e) {
    console.warn("Erro ao marcar offline:", e.message);
  }
  
  isInitialized = false;
  currentUserUid = null;
  currentUserEmail = null;
  presenceRef = null;
}

// 🔥 FUNÇÃO PARA MARCAR OFFLINE VIA SERVICE WORKER (ALTERNATIVA)
export function marcarOfflineViaBeacon(uid, email) {
  if (!uid || !navigator.sendBeacon) return;
  
  // Usar sendBeacon para garantir envio mesmo durante o fechamento da página
  const data = JSON.stringify({
    uid: uid,
    email: email,
    status: "offline",
    ultimaAtividade: Date.now(),
    timestamp: Date.now()
  });
  
  // Tentar enviar via fetch com keepalive
  fetch(`https://sisgestcme-default-rtdb.firebaseio.com/presenca/${uid}.json`, {
    method: 'PATCH',
    body: JSON.stringify({
      status: "offline",
      ultimaAtividade: Date.now(),
      ultimaAtualizacao: new Date().toLocaleString("pt-BR")
    }),
    keepalive: true,
    headers: { 'Content-Type': 'application/json' }
  }).catch(() => {});
}

export function pararPresenca() {
  if (intervalId) {
    clearInterval(intervalId);
    intervalId = null;
  }
  isInitialized = false;
}

export async function verificarStatusUsuario(uid) {
  try {
    const snap = await get(ref(db, `presenca/${uid}`));
    return snap.val() || { status: "offline" };
  } catch (error) {
    console.error("Erro ao verificar status:", error);
    return { status: "offline" };
  }
}