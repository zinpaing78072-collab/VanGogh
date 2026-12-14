package vangogh.account;

import java.io.BufferedReader;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * A one-connection SMTP server for tests: just enough of the dialogue for
 * JavaMail, on the loopback address, so the suite stays offline.
 */
final class FakeSmtpServer implements AutoCloseable {

    private final ServerSocket server;
    private final CountDownLatch done = new CountDownLatch(1);
    private final AtomicReference<String> transcript = new AtomicReference<>("");
    private final Thread thread;

    FakeSmtpServer() throws IOException {
        server = new ServerSocket(0, 1, InetAddress.getLoopbackAddress());
        server.setSoTimeout(10_000);
        thread = new Thread(this::serve, "fake-smtp");
        thread.setDaemon(true);
        thread.start();
    }

    int port() {
        return server.getLocalPort();
    }

    /** The commands and message body as received; waits for the dialogue to end. */
    String awaitMessage() throws InterruptedException {
        if (!done.await(10, TimeUnit.SECONDS)) {
            throw new AssertionError("the SMTP conversation never finished");
        }
        return transcript.get();
    }

    private void serve() {
        StringBuilder received = new StringBuilder();
        try (Socket socket = server.accept();
             BufferedReader in = new BufferedReader(new InputStreamReader(
                     socket.getInputStream(), StandardCharsets.UTF_8));
             BufferedWriter out = new BufferedWriter(new OutputStreamWriter(
                     socket.getOutputStream(), StandardCharsets.UTF_8))) {
            reply(out, "220 fake ESMTP");
            String line;
            boolean inData = false;
            while ((line = in.readLine()) != null) {
                if (inData) {
                    if (line.equals(".")) {
                        inData = false;
                        reply(out, "250 OK");
                        continue;
                    }
                    received.append(line).append('\n');
                    continue;
                }
                received.append(line).append('\n');
                String command = line.toUpperCase(Locale.ROOT);
                if (command.startsWith("EHLO") || command.startsWith("HELO")) {
                    reply(out, "250 fake");
                } else if (command.startsWith("DATA")) {
                    inData = true;
                    reply(out, "354 end with <CRLF>.<CRLF>");
                } else if (command.startsWith("QUIT")) {
                    reply(out, "221 bye");
                    break;
                } else {
                    reply(out, "250 OK");
                }
            }
        } catch (IOException error) {
            received.append("\n[server] ").append(error.getMessage());
        } finally {
            transcript.set(received.toString());
            done.countDown();
        }
    }

    private static void reply(BufferedWriter out, String line) throws IOException {
        out.write(line);
        out.write("\r\n");
        out.flush();
    }

    @Override
    public void close() throws IOException {
        server.close();
    }
}
