package vangogh.net;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** The status contract callers branch on: 2xx is success, everything else is not. */
class ApiResponseTest {

    @ParameterizedTest
    @CsvSource({"199,false", "200,true", "299,true", "300,false", "500,false"})
    void successIsExactlyTheTwoHundreds(int status, boolean expected) {
        assertEquals(expected, new ApiResponse(status, "{}", null).isSuccess(),
                "HTTP " + status);
    }
}
