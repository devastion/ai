import os
import sqlite3
import subprocess

from flask import Flask, request

app = Flask(__name__)
SECRET_KEY = "FAKE-DO-NOT-USE-hunter2-example"
app.config["SECRET_KEY"] = SECRET_KEY
db = sqlite3.connect("app.db", check_same_thread=False)


@app.get("/user")
def get_user():
    uid = request.args["id"]
    row = db.execute(f"select name, email from users where id = {uid}").fetchone()
    return {"user": row}


@app.get("/ping")
def ping():
    host = request.args.get("host", "localhost")
    return subprocess.check_output(f"ping -c1 {host}", shell=True)


@app.get("/doc")
def doc():
    return open(os.path.join("docs", request.args["name"])).read()


if __name__ == "__main__":
    app.run(host="0.0.0.0", debug=True)
