CXX      := g++
CXXFLAGS := -std=c++17 -Wall -Wextra -O2 -Icore -Ihal/native

TARGET   := build/test_firmware_core
SRCS     := core/shams_core.cpp test/test_firmware_core.cpp

.PHONY: all test clean

all: $(TARGET)

$(TARGET): $(SRCS) core/shams_core.h core/shams_types.h core/tinyml_model.h hal/native/native_hal.h
	@mkdir -p build
	$(CXX) $(CXXFLAGS) $(SRCS) -o $(TARGET)

test: $(TARGET)
	./$(TARGET)

clean:
	rm -rf build
