# Lab 04 — Transacciones de Bitcoin con WDK

El script genera dos billeteras Native SegWit (BIP-84), solicita fondos de
Bitcoin Testnet para la primera, envía entre 10 000 y 30 000 satoshis a la
segunda y muestra los UTXOs y balances resultantes.

La conexión a la cadena usa el backend Blockbook de Bitcoin Testnet sobre
HTTPS. Esto evita depender de puertos TCP de Electrum que algunas redes o
firewalls bloquean.

Para que la práctica también funcione antes de la primera confirmación del
faucet, el saldo disponible se calcula sumando los UTXOs. Las transacciones usan
una tarifa explícita de 1 sat/vB en Testnet y conservan el límite máximo de
comisión configurado en WDK.

> El enunciado menciona `regtest`, pero el faucet y el explorador indicados son
> de **Testnet**. Este proyecto usa Testnet de forma consistente porque un faucet
> público no puede financiar una red regtest local.

## Ejecución

```powershell
npm install
npm start
```

El programa mostrará la dirección emisora y esperará mientras se solicitan los
fondos manualmente en <https://coinfaucet.eu/en/btc-testnet/>. Después de que el
faucet envíe la transacción, se presiona Enter para continuar.

Si se cierra el programa antes de terminar, se puede recuperar la misma
billetera pasando la frase mostrada por el script:

```powershell
$env:SENDER_SEED="las doce palabras de la frase semilla"
npm start
```

La frase semilla usada aquí es sólo para Testnet. Nunca se debe reutilizar en
una billetera con fondos reales.

Para comprobar el proyecto sin conectarse a la red:

```powershell
npm run typecheck
```
