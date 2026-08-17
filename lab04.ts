import WDK from "@tetherto/wdk";
import WalletManagerBtc, { BlockbookClient } from "@tetherto/wdk-wallet-btc";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

const NETWORK = "testnet" as const;
const MIN_SEND_AMOUNT = 10_000;
const MAX_SEND_AMOUNT = 30_000;
const FEE_RATE = 1n; // satoshi por virtual byte

// Blockbook usa HTTPS (puerto 443), más compatible con redes que bloquean
// los puertos TCP públicos de Electrum.
const client = new BlockbookClient({
    url: "https://tbtc1.trezor.io/api",
});

type Utxo = Awaited<ReturnType<typeof client.listUnspent>>[number];

function randomSendAmount(maxSpendable: bigint): bigint {
    const upperLimit = Math.min(MAX_SEND_AMOUNT, Number(maxSpendable));
    const value =
        Math.floor(Math.random() * (upperLimit - MIN_SEND_AMOUNT + 1)) +
        MIN_SEND_AMOUNT;
    return BigInt(value);
}

function balanceFromUtxos(utxos: Utxo[]): bigint {
    return utxos.reduce((total, utxo) => total + BigInt(utxo.value), 0n);
}

function printUtxos(title: string, utxos: Utxo[]): void {
    console.log(`\n${title}`);
    if (utxos.length === 0) {
        console.log("  No hay UTXOs.");
        return;
    }

    utxos.forEach((utxo, index) => {
        console.log(`  UTXO #${index + 1}`);
        console.log(`    TXID:   ${utxo.tx_hash}`);
        console.log(`    vout:   ${utxo.tx_pos}`);
        console.log(`    valor:  ${utxo.value.toString()} satoshis`);
        console.log(`    altura: ${utxo.height ?? 0}`);
    });
}

async function waitForFaucet(address: string): Promise<Utxo[]> {
    let utxos = await client.listUnspent(address);
    if (utxos.length > 0) return utxos;

    console.log("\n[2] La billetera todavía no tiene fondos.");
    console.log("Solicita BTC Testnet para esta dirección:");
    console.log(address);
    console.log("Faucet: https://coinfaucet.eu/en/btc-testnet/");
    console.log(`Explorador: https://blockstream.info/testnet/address/${address}`);

    const terminal = createInterface({ input, output });
    try {
        while (utxos.length === 0) {
            await terminal.question(
                "\nCuando el faucet haya enviado los fondos, presiona Enter para consultar de nuevo...",
            );
            utxos = await client.listUnspent(address);
            if (utxos.length === 0) {
                console.log("Aún no aparecen UTXOs; espera unos segundos e inténtalo otra vez.");
            }
        }
    } finally {
        terminal.close();
    }
    return utxos;
}

async function main(): Promise<void> {
    console.log("=== LAB 04 - Transacciones de Bitcoin con WDK ===");
    console.log("Red: Bitcoin Testnet");

    // Permite reanudar la práctica si el faucet tarda y se cierra el proceso.
    const senderSeed =
        process.env.SENDER_SEED?.trim() || WDK.getRandomSeedPhrase(12);
    const isRecoveredWallet = Boolean(process.env.SENDER_SEED?.trim());
    const recipientSeed = WDK.getRandomSeedPhrase(12);

    const senderWallet = new WalletManagerBtc(senderSeed, {
        client,
        network: NETWORK,
        bip: 84,
        transactionMaxFee: 20_000n,
    });
    const recipientWallet = new WalletManagerBtc(recipientSeed, {
        client,
        network: NETWORK,
        bip: 84,
    });

    try {
        await client.connect();
        const sender = await senderWallet.getAccount(0);
        const recipient = await recipientWallet.getAccount(0);
        const senderAddress = await sender.getAddress();
        const recipientAddress = await recipient.getAddress();

        console.log(`\n[1] Billetera emisora ${isRecoveredWallet ? "recuperada" : "generada"}`);
        console.log("Dirección:", senderAddress);
        console.log("Frase semilla:", senderSeed);
        console.log("Guárdala únicamente para poder reanudar esta práctica.");

        const initialUtxos = await waitForFaucet(senderAddress);
        // getBalance() de WDK no incluye entradas sin confirmar cuando el
        // backend Blockbook devuelve unconfirmedOutgoing. La suma de UTXOs sí
        // representa lo que el constructor de la transacción puede gastar.
        const initialBalance = balanceFromUtxos(initialUtxos);
        printUtxos("UTXOs iniciales de la billetera emisora:", initialUtxos);
        console.log(`\nBalance disponible: ${initialBalance.toString()} satoshis`);

        console.log("\n[3] Billetera receptora generada");
        console.log("Dirección:", recipientAddress);
        const { amount: maxSpendable } = await sender.getMaxSpendable({
            feeRate: FEE_RATE,
        });
        if (maxSpendable < BigInt(MIN_SEND_AMOUNT)) {
            throw new Error(
                `El máximo gastable después de comisiones es ${maxSpendable} satoshis. ` +
                    `Se necesitan al menos ${MIN_SEND_AMOUNT}; solicita más fondos y ` +
                    "vuelve a ejecutar con SENDER_SEED.",
            );
        }

        const amount = randomSendAmount(maxSpendable);
        console.log(`Monto aleatorio: ${amount.toString()} satoshis`);

        const quote = await sender.quoteSendTransaction({
            to: recipientAddress,
            value: amount,
            feeRate: FEE_RATE,
        });
        const totalNeeded = amount + quote.fee;
        console.log(`Tarifa utilizada: ${FEE_RATE.toString()} sat/vB`);
        console.log(`Comisión estimada: ${quote.fee.toString()} satoshis`);

        if (initialBalance < totalNeeded) {
            throw new Error(
                `Fondos insuficientes: balance=${initialBalance}, requerido=${totalNeeded}. ` +
                    "Solicita más fondos y vuelve a ejecutar con SENDER_SEED.",
            );
        }

        console.log("\n[4] Enviando transacción...");
        const result = await sender.sendTransaction({
            to: recipientAddress,
            value: amount,
            feeRate: FEE_RATE,
        });
        console.log("Transacción enviada.");
        console.log("TXID:", result.hash);
        console.log(`Comisión real: ${result.fee.toString()} satoshis`);
        console.log(`Explorador: https://blockstream.info/testnet/tx/${result.hash}`);

        const [senderUtxos, recipientUtxos] = await Promise.all([
            client.listUnspent(senderAddress),
            client.listUnspent(recipientAddress),
        ]);
        const senderBalance = balanceFromUtxos(senderUtxos);
        const recipientBalance = balanceFromUtxos(recipientUtxos);

        console.log("\n[5] Estado final");
        printUtxos("Nuevos UTXOs de la billetera emisora:", senderUtxos);
        printUtxos("Nuevos UTXOs de la billetera receptora:", recipientUtxos);
        console.log(`\nBalance final emisor: ${senderBalance.toString()} satoshis`);
        console.log(`Balance final receptor: ${recipientBalance.toString()} satoshis`);
    } finally {
        recipientWallet.dispose();
        senderWallet.dispose();
        await client.close();
    }
}

main().catch((error: unknown) => {
    console.error("\nERROR:");
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
});
