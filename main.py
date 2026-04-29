import webbrowser
import threading
from editor.server import ServerThread


def main():
    server = ServerThread(port=0)
    server.start()
    port = server.actual_port
    url = f"http://127.0.0.1:{port}"
    print(f"Markdown Editor server started at {url}")
    webbrowser.open(url)

    try:
        stop_event = threading.Event()
        stop_event.wait()
    except KeyboardInterrupt:
        pass
    finally:
        print("Shutting down server...")
        server.shutdown()


if __name__ == "__main__":
    main()
