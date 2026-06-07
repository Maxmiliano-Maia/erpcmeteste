# 📚 ARCHITECTURE.md - SISGESTCME

## Visão Geral da Arquitetura

```
┌─────────────────────────────────────────────────────────┐
│                    NAVEGADOR WEB                         │
│  ┌─────────────────────────────────────────────────┐   │
│  │         Interface HTML/CSS/JavaScript            │   │
│  │  (index.html, login.html, usuarios.html, etc)   │   │
│  └─────────────────────────────────────────────────┘   │
│                          ↓                              │
│  ┌─────────────────────────────────────────────────┐   │
│  │            Camada de Lógica (JS)                │   │
│  │  • auth.js (autenticação)                       │   │
│  │  • crud.js (operações de dados)                 │   │
│  │  • dashboard.js (visualização)                  │   │
│  │  • rastreamento.js (histórico)                  │   │
│  └─────────────────────────────────────────────────┘   │
│                          ↓                              │
│  ┌─────────────────────────────────────────────────┐   │
│  │         Configuração Firebase (firebase.js)      │   │
│  └─────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────┘
              ↓                           ↓
    ┌──────────────────┐      ┌──────────────────┐
    │  Authentication  │      │  Realtime DB     │
    │  (Firebase Auth) │      │  (Firebase DB)   │
    └──────────────────┘      └──────────────────┘
              ↓                           ↓
    ┌────────────────────────────────────────┐
    │         FIREBASE (Google Cloud)        │
    │  ✅ 100% Client-side, sem backend      │
    │  ✅ HTTPS obrigatório                  │
    │  ✅ Regras de segurança Firebase       │
    └────────────────────────────────────────┘
```

## Arquitetura: 100% Client-Side

- **SEM servidor backend** próprio
- **Acesso direto** ao Firebase do navegador
- **Banco de dados em tempo real** (RTDB)
- **Autenticação via Firebase Auth**

---

## Módulos Principais

### 1. **firebase.js** 🔌
**Responsabilidade**: Inicialização e configuração do Firebase

```javascript
export { auth, db, storage };
```

**Exporta**:
- `auth` - Objeto de autenticação Firebase
- `db` - Referência ao banco de dados
- `storage` - Armazenamento de arquivos

---

### 2. **auth.js** 🔐
**Responsabilidade**: Gerenciamento de autenticação

**Funções principais**:
- `login(email, password)` - Autentica usuário
- `logout()` - Desconecta usuário
- `recuperarSenha(email)` - Enviar email de reset
- `verificarUsuarioAtivo(user)` - Verifica se usuário está ativo

---

### 3. **crud.js** 📝
**Responsabilidade**: Operações de dados (Create, Read, Update, Delete)

**Funções principais**:
- `registrarHistorico()` - Registra movimento de material
- `buscarMaterial()` - Busca por ID, lote ou descrição
- `atualizarStatus()` - Transição de status
- `adicionarMaterial()` - Cria novo material

---

## Fluxos de Operação

### Fluxo 1: Login
```
1. Usuário acessa login.html
2. Insere email e senha
3. login() (auth.js) valida credenciais
4. Firebase autentica
5. verificarUsuarioAtivo() confirma status
6. Redireciona para index.html ✅
```

### Fluxo 2: Movimentação de Material
```
1. Operador arrasta material entre colunas
2. Novo status selecionado
3. atualizarStatus() (crud.js) é chamada
4. registrarHistorico() registra no banco
5. Interface atualiza em tempo real ✅
6. Histórico fica disponível para auditoria
```

---

## Controle de Acesso

**Dois níveis de permissão**:

| Permissão | Funções |
|-----------|----------|
| **admin** | ✅ Criar/editar/deletar materiais<br>✅ Gerenciar usuários |
| **usuario** | ✅ Visualizar materiais<br>✅ Atualizar status |

---

*Última atualização: 15/05/2026*