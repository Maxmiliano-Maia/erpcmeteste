// auth-helpers.js
import { auth, db } from './firebase.js';
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

// ==================== FUNÇÕES DE VERIFICAÇÃO ====================

// Verifica se o usuário atual é admin (consulta o Firebase em tempo real)
export async function isUserAdmin() {
    try {
        const user = auth.currentUser;
        if (!user) return false;
        
        const userSnap = await get(ref(db, `usuarios/${user.uid}`));
        const userData = userSnap.val();
        return userData?.permissao === "admin";
    } catch (error) {
        console.error("Erro ao verificar admin:", error);
        return false;
    }
}

// Obtém a área do usuário atual
export async function getCurrentUserArea() {
    try {
        const user = auth.currentUser;
        if (!user) return "conferencia";
        
        const userSnap = await get(ref(db, `usuarios/${user.uid}`));
        return userSnap.val()?.area || "conferencia";
    } catch (error) {
        console.error("Erro ao obter área:", error);
        return "conferencia";
    }
}

// Obtém a permissão do usuário atual
export async function getCurrentUserPermission() {
    try {
        const user = auth.currentUser;
        if (!user) return "usuario";
        
        const userSnap = await get(ref(db, `usuarios/${user.uid}`));
        return userSnap.val()?.permissao || "usuario";
    } catch (error) {
        console.error("Erro ao obter permissão:", error);
        return "usuario";
    }
}

// Função que lança erro se não for admin (para funções críticas)
export async function requireAdmin() {
    const isAdmin = await isUserAdmin();
    if (!isAdmin) {
        throw new Error("❌ Acesso negado! Apenas administradores.");
    }
    return true;
}

// Função que retorna true/false (para controle de UI)
export async function checkAdmin() {
    return await isUserAdmin();
}