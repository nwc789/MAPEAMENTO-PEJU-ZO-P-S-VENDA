// Content script para extração de dados da página de faturamento (billing)

(function() {
    'use strict';

    // Função para extrair o número da venda da URL
    function extractSaleNumberFromUrl() {
        const urlParams = new URLSearchParams(window.location.search);
        return urlParams.get('searchText');
    }

    // Função para aguardar elemento aparecer
    function waitForElement(selector, timeout = 10000) {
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
                reject(new Error('Timeout aguardando tabela de faturamento'));
            }, timeout);
        });
    }

    // Função para extrair valor numérico de string formatada
    function parseValue(valueStr) {
        if (!valueStr) return 0;
        
        // Remove "R$", espaços, e não-quebráveis
        let cleanValue = valueStr.replace(/R\$/g, '').replace(/\s/g, '').replace(/\u00A0/g, '');
        
        // Remove pontos de milhar e substitui vírgula por ponto
        cleanValue = cleanValue.replace(/\./g, '').replace(',', '.');
        
        try {
            return parseFloat(cleanValue) || 0;
        } catch (e) {
            return 0;
        }
    }

    // Função para extrair todas as transações da tabela
    function extractTransactions() {
        const transactions = [];
        
        // Tenta encontrar todas as linhas da tabela
        // Baseado na estrutura do Mercado Livre, as linhas podem estar em diferentes containers
        
        // Seletor 1: Linhas de tabela tradicionais
        let rows = document.querySelectorAll('table tbody tr');
        
        // Seletor 2: Se não encontrar, tenta por divs com classe específica
        if (rows.length === 0) {
            rows = document.querySelectorAll('[class*="transaction"], [class*="charge-row"], [class*="billing-row"]');
        }
        
        // Seletor 3: Busca por estrutura de cards/divs que contenham valores em R$
        if (rows.length === 0) {
            // Procura por qualquer elemento que contenha "R$" no texto
            const allElements = document.querySelectorAll('*');
            const potentialRows = [];
            
            allElements.forEach(el => {
                const text = el.textContent;
                if (text.includes('R$') && text.includes('Venda #')) {
                    // Encontrou um elemento que parece ser uma transação
                    potentialRows.push(el);
                }
            });
            
            rows = potentialRows;
        }

        rows.forEach(row => {
            const rowText = row.textContent || row.innerText;
            
            // Verifica se a linha contém informações de transação
            if (!rowText.includes('R$')) return;
            
            // Extrai o tipo de transação (detalhes da tarifa)
            let transactionType = '';
            if (rowText.includes('Cancelamento')) {
                transactionType = 'cancelamento';
            } else if (rowText.includes('Custo') || rowText.includes('Taxa') || rowText.includes('Tarifa')) {
                transactionType = 'cobranca';
            }
            
            // Extrai o valor
            // Procura por padrões como "R$ 10,50" ou "-R$ 10,50"
            const valueMatches = rowText.match(/-?R\$\s*[\d.,]+/g);
            
            if (valueMatches && valueMatches.length > 0) {
                // Pega o último valor encontrado (geralmente é o valor final na linha)
                const valueStr = valueMatches[valueMatches.length - 1];
                const value = parseValue(valueStr);
                
                // Verifica se o valor está cancelado (texto "CANCELADO" na linha)
                const isCancelled = rowText.includes('CANCELADO');
                
                transactions.push({
                    type: transactionType,
                    valueStr: valueStr,
                    value: value,
                    isCancelled: isCancelled,
                    rawText: rowText.trim()
                });
            }
        });
        
        return transactions;
    }

    // Função para calcular o faturamento real
    function calculateRealBilling(transactions) {
        let positiveSum = 0;
        let negativeSum = 0;
        
        transactions.forEach(transaction => {
            // Ignora valores que estão marcados como CANCELADO (não foram cobrados)
            if (transaction.isCancelled) {
                return;
            }
            
            if (transaction.value > 0) {
                positiveSum += transaction.value;
            } else if (transaction.value < 0) {
                negativeSum += Math.abs(transaction.value);
            }
        });
        
        // Calcula o resultado: positivos - negativos
        const result = positiveSum - negativeSum;
        
        return {
            positiveSum: positiveSum,
            negativeSum: negativeSum,
            result: result,
            isZero: Math.abs(result) < 0.11, // Tolerância de R$ 0,10
            transactionCount: transactions.length
        };
    }

    // Função para formatar valor em reais
    function formatCurrency(value) {
        const absValue = Math.abs(value);
        const formatted = absValue.toLocaleString('pt-BR', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        
        if (value < 0) {
            return `-R$ ${formatted}`;
        } else {
            return `R$ ${formatted}`;
        }
    }

    // Função principal de extração
    async function extractBillingData() {
        try {
            const saleNumber = extractSaleNumberFromUrl();
            
            if (!saleNumber) {
                return {
                    success: false,
                    error: 'Número da venda não encontrado na URL',
                    saleNumber: null
                };
            }
            
            // Aguarda a tabela carregar (timeout de 10 segundos)
            await waitForElement('body', 10000);
            
            // Aguarda um pouco mais para garantir que o conteúdo dinâmico carregou
            await new Promise(resolve => setTimeout(resolve, 2000));
            
            // Extrai as transações
            const transactions = extractTransactions();
            
            if (transactions.length === 0) {
                return {
                    success: false,
                    error: 'Nenhuma transação encontrada na página',
                    saleNumber: saleNumber
                };
            }
            
            // Calcula o faturamento real
            const billing = calculateRealBilling(transactions);
            
            return {
                success: true,
                saleNumber: saleNumber,
                transactions: transactions,
                billing: {
                    positive: billing.positiveSum,
                    negative: billing.negativeSum,
                    result: billing.result,
                    resultFormatted: formatCurrency(billing.result),
                    isZero: billing.isZero,
                    transactionCount: billing.transactionCount
                }
            };
            
        } catch (error) {
            return {
                success: false,
                error: error.message,
                saleNumber: extractSaleNumberFromUrl()
            };
        }
    }

    // Listener para mensagens do background
    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'extractBillingData') {
            extractBillingData().then(data => {
                sendResponse(data);
            }).catch(error => {
                sendResponse({
                    success: false,
                    error: error.message
                });
            });
            return true; // Indica que a resposta será assíncrona
        }
    });

    // Extrai dados automaticamente quando a página carrega
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => {
            setTimeout(() => {
                extractBillingData().then(data => {
                    chrome.runtime.sendMessage({
                        action: 'billingDataExtracted',
                        data: data
                    });
                });
            }, 2000);
        });
    } else {
        // Página já carregada
        setTimeout(() => {
            extractBillingData().then(data => {
                chrome.runtime.sendMessage({
                    action: 'billingDataExtracted',
                    data: data
                });
            });
        }, 2000);
    }
})();
