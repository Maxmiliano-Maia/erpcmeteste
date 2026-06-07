import { db } from "./firebase.js";
import { ref, get } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-database.js";

let materiaisCache = null;
let kitsCache = null;
let carregandoMateriais = false;
let carregandoKits = false;
let carregamentoMateriaisPromise = null;
let carregamentoKitsPromise = null;

// Função para pré-carregar todos os dados necessários
export async function preCarregarDados() {
  console.log("🔄 Pré-carregando dados para autocomplete...");
  
  if (!carregamentoMateriaisPromise) {
    carregamentoMateriaisPromise = carregarMateriaisDoCatalogo();
  }
  
  if (!carregamentoKitsPromise) {
    carregamentoKitsPromise = carregarKitsDoFirebase();
  }
  
  await Promise.all([carregamentoMateriaisPromise, carregamentoKitsPromise]);
  console.log("✅ Dados pré-carregados para autocomplete");
}

export async function carregarMateriaisDoCatalogo() {
  if (materiaisCache) return materiaisCache;
  if (carregandoMateriais) return carregamentoMateriaisPromise;
  
  carregandoMateriais = true;
  
  try {
    const snap = await get(ref(db, "materiais_cadastrados"));
    const materiais = snap.val() || {};
    
    const materiaisAtivos = [];
    for (let id in materiais) {
      if (materiais[id].ativo !== false && materiais[id].nome) {
        materiaisAtivos.push(materiais[id].nome);
      }
    }
    
    materiaisAtivos.sort();
    materiaisCache = materiaisAtivos;
    console.log(`✅ ${materiaisCache.length} materiais carregados para autocomplete`);
    return materiaisAtivos;
  } catch (error) {
    console.error("Erro ao carregar materiais do catálogo:", error);
    return [];
  } finally {
    carregandoMateriais = false;
  }
}

export async function carregarKitsDoFirebase() {
  if (kitsCache) return kitsCache;
  if (carregandoKits) return carregamentoKitsPromise;
  
  carregandoKits = true;
  
  try {
    const kitsSnap = await get(ref(db, "kits"));
    const kits = kitsSnap.val() || {};
    
    const nomesKits = [];
    for (let id in kits) {
      if (kits[id] && kits[id].nome) {
        nomesKits.push(kits[id].nome);
      }
    }
    
    nomesKits.sort();
    kitsCache = nomesKits;
    console.log(`✅ ${kitsCache.length} kits carregados para autocomplete:`, kitsCache);
    return nomesKits;
  } catch (error) {
    console.error("Erro ao carregar kits do Firebase:", error);
    return [];
  } finally {
    carregandoKits = false;
  }
}

export function getMateriaisSugeridos() {
  return materiaisCache || [];
}

export function getKitsSugeridos() {
  return kitsCache || [];
}

// Versão síncrona para uso no init (usa cache ou retorna array vazio)
export function setupAutocomplete(inputElement, tipo = "material") {
  if (!inputElement) return;
  
  let debounceTimer;
  
  // Remover datalist anterior se existir
  const oldDatalistId = inputElement.getAttribute("list");
  if (oldDatalistId) {
    const oldDatalist = document.getElementById(oldDatalistId);
    if (oldDatalist) oldDatalist.remove();
  }
  
  inputElement.addEventListener("input", function(e) {
    clearTimeout(debounceTimer);
    const valor = this.value.toLowerCase().trim();
    
    if (valor.length < 2) {
      removerDatalist(this);
      return;
    }
    
    debounceTimer = setTimeout(async () => {
      let sugestoes = [];
      
      if (tipo === "material") {
        let materiais = materiaisCache;
        if (!materiais) {
          materiais = await carregarMateriaisDoCatalogo();
        }
        sugestoes = materiais.filter(m => 
          m.toLowerCase().includes(valor)
        );
      } else if (tipo === "kit") {
        let kits = kitsCache;
        if (!kits) {
          kits = await carregarKitsDoFirebase();
        }
        sugestoes = kits.filter(kitNome => 
          kitNome.toLowerCase().includes(valor)
        );
      }
      
      mostrarSugestoes(inputElement, sugestoes.slice(0, 10));
    }, 300);
  });
}

function removerDatalist(input) {
  const datalistId = input.getAttribute("list");
  if (datalistId) {
    const datalist = document.getElementById(datalistId);
    if (datalist) datalist.remove();
    input.removeAttribute("list");
  }
}

function mostrarSugestoes(input, sugestoes) {
  removerDatalist(input);
  
  if (sugestoes.length === 0) return;
  
  const datalistId = "autocomplete-datalist-" + Date.now();
  const datalist = document.createElement("datalist");
  datalist.id = datalistId;
  
  sugestoes.forEach(sugestao => {
    const option = document.createElement("option");
    option.value = sugestao;
    datalist.appendChild(option);
  });
  
  document.body.appendChild(datalist);
  input.setAttribute("list", datalistId);
}

// Função para limpar cache (útil após edições)
export function limparCacheKits() {
  kitsCache = null;
  carregandoKits = false;
  carregamentoKitsPromise = null;
}

export function limparCacheMateriais() {
  materiaisCache = null;
  carregandoMateriais = false;
  carregamentoMateriaisPromise = null;
}