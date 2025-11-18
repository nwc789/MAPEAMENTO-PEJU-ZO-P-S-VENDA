// Background service worker otimizado para processamento paralelo rápido

let processingQueue = [];
let results = [];
let isProcessing = false; // Deve ser false por padrão
const STORAGE_KEY_QUEUE = 'processingQueue';
const STORAGE_KEY_RESULTS = 'results';
let activeTabs = new Map(); // Mapeia tabId -> saleNumber
const MAX_PARALLEL_TABS = 20; // Processa 20 vendas simultaneamente (otimizado)
const TAB_TIMEOUT = 6000; // 6 segundos de timeout por aba (otimizado)
let lastNotifiedCount = 0; // ← NOVO: Rastreia quantos resultados já foram notificados

// Função para salvar o estado
function saveState() {
    chrome.storage.local.set({
        [STORAGE_KEY_QUEUE]: processingQueue,
        [STORAGE_KEY_RESULTS]: results
    });
}

// Função para carregar o estado
async function loadState() {
    const data = await chrome.storage.local.get([STORAGE_KEY_QUEUE, STORAGE_KEY_RESULTS]);
    
    // Se já estiver processando (o que não deveria acontecer ao carregar), não faz nada.
    if (isProcessing) return;
    
    if (data[STORAGE_KEY_QUEUE] && data[STORAGE_KEY_QUEUE].length > 0) {
        processingQueue = data[STORAGE_KEY_QUEUE];
        results = data[STORAGE_KEY_RESULTS] || [];
        lastNotifiedCount = results.length; // ← NOVO: Inicializa com o tamanho atual
        isProcessing = true; // Define como true para iniciar a retomada
        console.log(`Processamento retomado. ${processingQueue.length} vendas na fila.`);
        
        // Notifica o popup que o processamento está em andamento (se estiver aberto)
        notifyProgress();
        
        // Reinicia o processamento
        for (let i = 0; i < Math.min(MAX_PARALLEL_TABS, processingQueue.length); i++) {
            processNextSale();
        }
    } else {
        // Carrega apenas os resultados se não houver fila de processamento
        results = data[STORAGE_KEY_RESULTS] || [];
        lastNotifiedCount = results.length; // ← NOVO: Inicializa com o tamanho atual
        // Se houver resultados, garante que o estado de processamento é false
        isProcessing = false;
    }
}

// Limpa o estado
function clearState() {
    chrome.storage.local.remove([STORAGE_KEY_QUEUE, STORAGE_KEY_RESULTS]);
}

// Carrega o estado ao iniciar o service worker
loadState();

// Listener para mensagens
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'startProcessing') {
        startProcessing(request.salesList);
        sendResponse({ success: true });
    } else if (request.action === 'saleDataExtracted') {
        handleExtractedData(request.data, sender.tab);
    } else if (request.action === 'getResults') {
        sendResponse({ results: results });
    } else if (request.action === 'stopProcessing') {
        stopProcessing();
        sendResponse({ success: true });
    } else if (request.action === 'checkProcessingStatus') {
        sendResponse({ isProcessing: isProcessing });
    }
    return true;
});

// Inicia o processamento da lista de vendas
async function startProcessing(salesList) {
    processingQueue = [...salesList];
    results = [];
    lastNotifiedCount = 0; // ← NOVO: Reseta o contador
    activeTabs.clear();
    isProcessing = true;
    
    // Salva o estado inicial
    saveState();
    
    // Inicia múltiplas abas em paralelo
    for (let i = 0; i < Math.min(MAX_PARALLEL_TABS, processingQueue.length); i++) {
        processNextSale();
    }
}

// Processa a próxima venda da fila
async function processNextSale() {
    if (!isProcessing || processingQueue.length === 0) {
        // Verifica se todas as abas ativas terminaram
        if (activeTabs.size === 0) {
            isProcessing = false;
            notifyProcessingComplete();
        }
        return;
    }
    
    const saleNumber = processingQueue.shift();
    const url = `https://www.mercadolivre.com.br/vendas/${saleNumber}/detalhe`;
    
    try {
        // Cria uma nova aba em background
        const tab = await chrome.tabs.create({ 
            url: url, 
            active: false,
            pinned: false
        });
        
        // Registra a aba ativa
        activeTabs.set(tab.id, {
            saleNumber: saleNumber,
            startTime: Date.now()
        });
        
        // Define timeout para fechar a aba se demorar muito
        setTimeout(() => {
            if (activeTabs.has(tab.id)) {
                console.warn(`Timeout para venda ${saleNumber}`);
                handleTimeout(tab.id, saleNumber);
            }
        }, TAB_TIMEOUT);
        
    } catch (error) {
        console.error('Erro ao processar venda:', error);
        results.push({
            saleNumber: saleNumber,
            success: false,
            error: error.message
        });
        
        notifyProgress();
        processNextSale(); // Continua com a próxima
    }
}

// Manipula timeout de aba
function handleTimeout(tabId, saleNumber) {
    activeTabs.delete(tabId);
    
    results.push({
        saleNumber: saleNumber,
        success: false,
        error: 'Timeout - página demorou muito para carregar'
    });
    
    // Fecha a aba
    chrome.tabs.remove(tabId).catch(() => {});
    
    notifyProgress();
    saveState(); // Salva o estado após erro/timeout
    processNextSale(); // Continua com a próxima
}

// Manipula os dados extraídos
async function handleExtractedData(data, tab) {
    if (!tab || !tab.id) return;
    
    const tabInfo = activeTabs.get(tab.id);
    if (!tabInfo) return;
    
    // Remove da lista de abas ativas
    activeTabs.delete(tab.id);
    
    // Fecha a aba imediatamente
    chrome.tabs.remove(tab.id).catch(() => {});
    
    // Verifica se a venda tem valor negativo e precisa verificar o billing
    if (data.success && data.numericValue !== null && data.numericValue < 0) {
        // Abre a página de billing para verificar o faturamento real
        await checkBillingForNegativeSale(data);
    } else {
        // Adiciona aos resultados normalmente
        results.push(data);
        
        // Notifica o progresso
        notifyProgress();
        
        // Salva o estado apenas a cada 10 resultados para reduzir I/O
        if (results.length % 10 === 0) {
            saveState();
        }
        
        // Processa a próxima venda (mantém o paralelismo)
        processNextSale();
    }
}

// Notifica o popup sobre o progresso
function notifyProgress() {
    const total = results.length + processingQueue.length + activeTabs.size;
    
    // ← NOVO: Envia apenas os novos resultados desde a última notificação
    const newResults = results.slice(lastNotifiedCount);
    lastNotifiedCount = results.length;
    
    chrome.runtime.sendMessage({
        action: 'progressUpdate',
        current: results.length,
        total: total,
        active: activeTabs.size,
        queued: processingQueue.length,
        results: newResults // ← CORRIGIDO: Envia apenas novos resultados
    }).catch(() => {
        // Popup pode estar fechado, ignora erro
    });
}

// Notifica que o processamento foi concluído
function notifyProcessingComplete() {
    // ← NOVO: Envia apenas os novos resultados desde a última notificação
    const newResults = results.slice(lastNotifiedCount);
    lastNotifiedCount = results.length;
    
    chrome.runtime.sendMessage({
        action: 'processingComplete',
        results: newResults // ← CORRIGIDO: Envia apenas novos resultados
    }).catch(() => {
        // Popup pode estar fechado, ignora erro
    });
    
    // Salva o estado final
    saveState();
    
    // Limpa o estado salvo após um pequeno delay para garantir que o popup recebeu os dados
    setTimeout(() => {
        clearState();
    }, 1000);
}

// Para o processamento
function stopProcessing() {
    isProcessing = false;
    processingQueue = [];
    
    // Fecha todas as abas ativas
    activeTabs.forEach((info, tabId) => {
        chrome.tabs.remove(tabId).catch(() => {});
    });
    
    activeTabs.clear();
    notifyProcessingComplete();
    clearState(); // Garante que o estado é limpo ao parar
}

// Verifica o billing de uma venda negativa
async function checkBillingForNegativeSale(saleData) {
    const billingUrl = `https://myaccount.mercadolivre.com.br/billing/cnc/detail/charges?searchText=${saleData.saleNumber}&fromSales=true`;
    
    try {
        // Cria uma nova aba para a página de billing
        const billingTab = await chrome.tabs.create({ 
            url: billingUrl, 
            active: false,
            pinned: false
        });
        
        // Aguarda a página carregar e extrai os dados
        // Define timeout de 10 segundos para a extração
        const timeoutPromise = new Promise((resolve) => {
            setTimeout(() => {
                resolve({
                    success: false,
                    error: 'Timeout ao verificar billing'
                });
            }, 10000);
        });
        
        const billingDataPromise = new Promise((resolve) => {
            // Listener temporário para receber os dados do billing
            const listener = (request, sender) => {
                if (request.action === 'billingDataExtracted' && sender.tab && sender.tab.id === billingTab.id) {
                    chrome.runtime.onMessage.removeListener(listener);
                    resolve(request.data);
                }
            };
            chrome.runtime.onMessage.addListener(listener);
        });
        
        const billingData = await Promise.race([billingDataPromise, timeoutPromise]);
        
        // Fecha a aba de billing
        chrome.tabs.remove(billingTab.id).catch(() => {});
        
        // Adiciona os dados de billing ao resultado da venda
        if (billingData.success && billingData.billing) {
            saleData.billingCheck = {
                checked: true,
                positive: billingData.billing.positive,
                negative: billingData.billing.negative,
                result: billingData.billing.result,
                resultFormatted: billingData.billing.resultFormatted,
                isZero: billingData.billing.isZero,
                transactionCount: billingData.billing.transactionCount
            };
        } else {
            saleData.billingCheck = {
                checked: false,
                error: billingData.error || 'Erro ao verificar billing'
            };
        }
        
    } catch (error) {
        console.error('Erro ao verificar billing:', error);
        saleData.billingCheck = {
            checked: false,
            error: error.message
        };
    }
    
    // Adiciona aos resultados
    results.push(saleData);
    
    // Notifica o progresso
    notifyProgress();
    
    // Salva o estado apenas a cada 10 resultados para reduzir I/O
    if (results.length % 10 === 0) {
        saveState();
    }
    
    // Processa a próxima venda (mantém o paralelismo)
    processNextSale();
}

// Listener para quando uma aba é fechada manualmente
chrome.tabs.onRemoved.addListener((tabId) => {
    if (activeTabs.has(tabId)) {
        const tabInfo = activeTabs.get(tabId);
        activeTabs.delete(tabId);
        
        // Adiciona como erro se não foi processada
        const alreadyProcessed = results.some(r => r.saleNumber === tabInfo.saleNumber);
        if (!alreadyProcessed) {
            results.push({
                saleNumber: tabInfo.saleNumber,
                success: false,
                error: 'Aba fechada antes de completar'
            });
            notifyProgress();
            saveState(); // Salva o estado após erro de fechamento manual
        }
        
        // Continua processando
        if (isProcessing) {
            processNextSale();
        }
    }
});
