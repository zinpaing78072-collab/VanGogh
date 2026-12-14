#!/usr/bin/env node
/**
 * Checks the SMTP login in ~/.van-gogh/mail.conf without sending mail.
 *
 *   node scripts/check-smtp.mjs
 *
 * Exit codes: 0 accepted, 1 refused (Google answers 535 for a wrong or revoked
 * app password), 2 network/TLS failure, 3 the file is missing required keys.
 * The password is never printed; only its length is.
 */
import net from "node:net";
import os from "node:os";
import tls from "node:tls";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const CONFIG = join(os.homedir(), ".van-gogh", "mail.conf");

function readValues(path) {
    let text;
    try {
        text = readFileSync(path, "utf8");
    } catch {
        return {};
    }
    const values = {};
    for (let line of text.split(/\r?\n/)) {
        line = line.replace(/^\uFEFF/, "").trim();
        if (!line || line.startsWith("#") || line.startsWith(";")) continue;
        const equals = line.indexOf("=");
        if (equals <= 0) continue;
        const key = line.slice(0, equals).trim();
        const value = line.slice(equals + 1).trim();
        if (key && value) values[key] = value;
    }
    return values;
}

/** Buffers one socket into whole SMTP lines, so replies can be awaited. */
function reader(socket) {
    let buffer = "";
    const queue = [];
    let wake = null;
    let failure = null;

    const resume = () => {
        if (!wake) return;
        const resolve = wake;
        wake = null;
        resolve();
    };
    const fail = (error) => {
        failure ??= error;
        resume();
    };

    socket.on("data", (chunk) => {
        buffer += chunk.toString("utf8");
        let newline;
        while ((newline = buffer.indexOf("\n")) >= 0) {
            queue.push(buffer.slice(0, newline).replace(/\r$/, ""));
            buffer = buffer.slice(newline + 1);
        }
        resume();
    });
    socket.on("error", fail);
    socket.on("close", () => fail(new Error("the server closed the connection")));

    return async function nextLine() {
        while (queue.length === 0) {
            if (failure) throw failure;
            await new Promise((resolve) => {
                wake = resolve;
            });
        }
        return queue.shift();
    };
}

class SmtpError extends Error {
    constructor(reply) {
        super(reply.text);
        this.reply = reply;
    }
}

/** Reads a full reply: "250-" lines continue, "250 " ends it. */
async function readReply(nextLine) {
    const lines = [];
    for (;;) {
        const line = await nextLine();
        lines.push(line);
        if (/^\d{3}(?: |$)/.test(line)) {
            return { code: Number(line.slice(0, 3)), text: lines.join("\n") };
        }
    }
}

function openSocket(host, port, implicit) {
    if (implicit) return tls.connect({ host, port, servername: host });
    return net.connect({ host, port });
}

function send(socket, line) {
    socket.write(line + "\r\n");
}

async function main() {
    const values = readValues(CONFIG);
    const host = values.smtpHost?.trim();
    const port = Number(values.smtpPort || 587);
    const tlsMode = (values.smtpTls || "starttls").toLowerCase();
    const user = values.smtpUser?.trim();
    const password = (values.smtpPassword || "").replace(/\s+/g, "");
    const from = values.from?.trim() || user;

    console.log(`reading ${CONFIG}`);
    console.log(`server ${host ?? "(missing)"}:${port} tls=${tlsMode}`);
    console.log(
        `user ${user ?? "(missing)"} from ${from ?? "(missing)"} password ${password.length} chars`
    );

    if (!host || !user || !password) {
        console.error("mail.conf needs smtpHost, smtpUser and smtpPassword.");
        process.exitCode = 3;
        return;
    }
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
        console.error(`smtpPort is not a port number: ${values.smtpPort}`);
        process.exitCode = 3;
        return;
    }

    const implicit = ["ssl", "smtps", "implicit"].includes(tlsMode);
    let socket = openSocket(host, port, implicit);
    const armTimeout = (target) =>
        target.setTimeout(20000, () =>
            target.destroy(new Error("timed out after 20s"))
        );
    armTimeout(socket);

    let nextLine = reader(socket);
    let upgraded = implicit;

    const session = async () => {
        const greeting = await readReply(nextLine);
        if (greeting.code !== 220) throw new SmtpError(greeting);

        await send(socket, `EHLO ${os.hostname()}`);
        let ehlo = await readReply(nextLine);
        if (ehlo.code !== 250) throw new SmtpError(ehlo);

        if (!upgraded && tlsMode !== "none") {
            await send(socket, "STARTTLS");
            const ready = await readReply(nextLine);
            if (ready.code !== 220) throw new SmtpError(ready);

            const plain = socket;
            plain.removeAllListeners("data");
            socket = tls.connect({ socket: plain, servername: host });
            armTimeout(socket);
            nextLine = reader(socket);
            upgraded = true;

            await send(socket, `EHLO ${os.hostname()}`);
            ehlo = await readReply(nextLine);
            if (ehlo.code !== 250) throw new SmtpError(ehlo);
        }

        const token = Buffer.from(`\0${user}\0${password}`, "utf8").toString("base64");
        await send(socket, `AUTH PLAIN ${token}`);
        const auth = await readReply(nextLine);
        if (auth.code !== 235) throw new SmtpError(auth);
    };

    try {
        await session();
        console.log("LOGIN OK - these credentials work; restart VanGogh to use them.");
        socket.end("QUIT\r\n");
    } catch (error) {
        if (error instanceof SmtpError) {
            console.error(`LOGIN REFUSED (${error.reply.code}) ${error.reply.text}`);
            if (error.reply.code === 535) {
                console.error(
                    "Google refused the password. Create a fresh app password for this"
                );
                console.error(
                    "address at https://myaccount.google.com/apppasswords and run this again."
                );
            }
            process.exitCode = 1;
        } else {
            console.error(`SMTP ERROR: ${error.message}`);
            process.exitCode = 2;
        }
        socket.destroy();
    }
}

await main();