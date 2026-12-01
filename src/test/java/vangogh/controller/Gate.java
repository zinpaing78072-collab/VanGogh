package vangogh.controller;

import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * A fetch that only finishes when the test says so, so "the command returns
 * before the fetch completes" is asserted as ordering rather than a stopwatch
 * threshold.
 *
 * <p>The waits are bounded on purpose: a controller that does block on the
 * fetch lets the gate time out and the assertion then fails with a useful
 * message instead of hanging the suite.
 */
final class Gate {

    private final CountDownLatch started = new CountDownLatch(1);
    private final CountDownLatch open = new CountDownLatch(1);

    /** Called on the fetch thread: announce the start, then wait for release. */
    void enter() {
        started.countDown();
        try {
            open.await(2, TimeUnit.SECONDS);
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
        }
    }

    /** Waits until the controller has actually begun the fetch. */
    void awaitStarted() throws InterruptedException {
        if (!started.await(2, TimeUnit.SECONDS)) {
            throw new AssertionError("the controller never started the fetch");
        }
    }

    void release() {
        open.countDown();
    }
}
