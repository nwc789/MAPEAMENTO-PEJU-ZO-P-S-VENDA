// Content script otimizado para extração rápida de dados

(function() {
    'use strict';

    // Função para extrair o número da venda
    function extractSaleNumber() {
        const match = window.location.pathname.match(/\/vendas\/(\d+)\//);
        if (match) {
            return match[1];
        }
        
        const titleElement = document.querySelector('.sc-detail-title__text');
        if (titleElement) {
            const textMatch = titleElement.textContent.match(/Venda #(\d+)/);
            if (textMatch) {
                return textMatch[1];
            }
        }
        
        return null;
    }

    // Função para extrair o status da venda
    function extractStatus() {
        const statusElement = document.querySelector('.sc-status__title');
        if (statusElement) {
            return statusElement.textContent.trim();
        }
        return 'Status não encontrado';
    }

    // Função para verificar se a reputação está afetada
    function checkReputationStatus() {
        // Procura pelo badge de "Reputação afetada"
        const reputationBadge = document.querySelector('.sc-key-message');
        if (reputationBadge) {
            const text = reputationBadge.textContent.toLowerCase();
            if (text.includes('reputação afetada') || text.includes('reputacao afetada')) {
                return 'AFETADA';
            }
        }
        
        // Procura por outros indicadores de reputação afetada
        const allText = document.body.textContent.toLowerCase();
        if (allText.includes('reputação afetada') || allText.includes('reputacao afetada')) {
            return 'AFETADA';
        }
        
        return 'NÃO AFETADA';
    }

    // Função para verificar se o dinheiro está disponível
    function checkMoneyAvailability() {
        // Procura pelo alerta "O dinheiro não está disponível"
        const hints = document.querySelectorAll('.sc-account-hint');
        for (const hint of hints) {
            const text = hint.textContent.toLowerCase();
            if (text.includes('dinheiro não está disponível') || 
                text.includes('dinheiro nao esta disponivel')) {
                return 'NÃO DISPONÍVEL';
            }
        }
        
        // Procura em todo o texto da página
        const allText = document.body.textContent.toLowerCase();
        if (allText.includes('o dinheiro não está disponível') || 
            allText.includes('o dinheiro nao esta disponivel')) {
            return 'NÃO DISPONÍVEL';
        }
        
	        return 'DISPONÍVEL';
	    }
	
	    // Função para extrair o link do Mercado Pago
	    // Função para extrair o status de Devolução/Reclamação
	    function extractReturnClaimStatus() {
	        const allText = document.body.textContent;
	        
	        if (allText.includes('Devolução em preparação') || allText.includes('Devolução a caminho')) {
	            return 'DEVOLUÇÃO EM ANDAMENTO';
	        }
	        
	        if (allText.includes('Reclamação aberta') || allText.includes('Reclamação em mediação')) {
	            return 'RECLAMAÇÃO EM ANDAMENTO';
	        }
	        
	        return 'NENHUM';
	    }
	
	    function extractMercadoPagoLink() {
	        // Procura por todos os links que contenham o texto "Ir para o Mercado Pago"
	        // Usando XPath para maior precisão e robustez
	        const xpath = "//a[contains(translate(., 'IR PARA O MERCADO PAGO', 'ir para o mercado pago'), 'ir para o mercado pago')]";
	        const result = document.evaluate(xpath, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null);
	        
	        if (result.singleNodeValue) {
	            return result.singleNodeValue.href;
	        }
	        
	        // Fallback para o seletor CSS anterior, caso o XPath falhe
	        const links = document.querySelectorAll('a.sc-action_action');
	        for (const link of links) {
	            const linkText = link.textContent.trim().toLowerCase();
	            if (linkText.includes('ir para o mercado pago')) {
	                return link.href;
	            }
	        }
	        
	        return null;
	    }
	
	    // Função para extrair o valor total
    function extractTotalValue() {
        // Procura por todas as linhas de conta
        const accountRows = document.querySelectorAll('.sc-account-rows__row');
        
        for (const row of accountRows) {
            const labelDiv = row.querySelector('.sc-account-rows__row__label');
            if (labelDiv && labelDiv.textContent.includes('Total')) {
                const priceDiv = row.querySelector('.sc-account-rows__row__price');
                if (priceDiv) {
                    return priceDiv.textContent.trim();
                }
            }
        }
        
        return null;
    }

    // Função para converter valor em número
    function parseValue(valueStr) {
        if (!valueStr) return null;
        
        let cleanValue = valueStr.replace(/R\$/g, '').replace(/\s/g, '').replace(/\u00A0/g, '');
        cleanValue = cleanValue.replace(/\./g, '').replace(',', '.');
        
        try {
            return parseFloat(cleanValue);
        } catch (e) {
            return null;
        }
    }

    // Aguarda um elemento aparecer (com timeout reduzido)
    function waitForElement(selector, timeout = 5000) {
        return new Promise((resolve, reject) => {
            const element = document.querySelector(selector);
            if (element) {
                resolve(element);
                return;
            }

            const observer = new MutationObserver(() => {
                const element = document.querySelector(selector);
                if (element) {
                    observer.disconnect();
                    resolve(element);
                }
            });

            observer.observe(document.body, {
                childList: true,
                subtree: true
            });

            setTimeout(() => {
                observer.disconnect();
                reject(new Error('Timeout'));
            }, timeout);
        });
    }

    // Função principal de extração (otimizada)
    async function extractSaleData() {
        try {
            // Aguarda apenas o elemento principal (reduzido para 3 segundos)
            await waitForElement('.sc-detail-title__text', 3000);
            
            // Extração imediata sem delays
            const saleNumber = extractSaleNumber();
            const status = extractStatus();
            const totalValue = extractTotalValue();
	            const numericValue = parseValue(totalValue);
	            const reputationStatus = checkReputationStatus();
	            const moneyAvailability = checkMoneyAvailability();
	            const mercadoPagoLink = extractMercadoPagoLink();
	            const returnClaimStatus = extractReturnClaimStatus();
	            
	            return {
	                success: true,
                saleNumber: saleNumber,
                status: status,
                totalValue: totalValue || 'N/A',
	                numericValue: numericValue,
	                reputationStatus: reputationStatus,
	                moneyAvailability: moneyAvailability,
	                mercadoPagoLink: mercadoPagoLink,
	                returnClaimStatus: returnClaimStatus,
	                url: window.location.href
	            };
        } catch (error) {
            return {
                success: false,
                error: error.message,
                saleNumber: extractSaleNumber(),
                reputationStatus: 'DESCONHECIDO',
                moneyAvailability: 'DESCONHECIDO',
                url: window.location.href
            };
        }
    }

    // Listener para mensagens do popup/background
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'extractData') {
            extractSaleData().then(data => {
                sendResponse(data);
            }).catch(error => {
                sendResponse({
                    success: false,
                    error: error.message
                });
            });
            return true;
        }
    });

    // Extrai dados automaticamente quando a página carrega (sem delays)
    // Usa DOMContentLoaded para começar mais cedo
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            setTimeout(() => {
                extractSaleData().then(data => {
                    chrome.runtime.sendMessage({
                        action: 'saleDataExtracted',
                        data: data
                    });
                });
            }, 200); // Delay mínimo de 200ms (otimizado)
        });
    } else {
        // Página já carregada
        setTimeout(() => {
            extractSaleData().then(data => {
                chrome.runtime.sendMessage({
                    action: 'saleDataExtracted',
                    data: data
                });
            });
        }, 200); // Delay otimizado
    }
})();
