"""Parse source only; never import or execute the inspected application."""
import ast
import copy
import hashlib
import json
import sys


class Normalize(ast.NodeTransformer):
    def __init__(self):
        self.names = {}

    def name(self, value):
        return self.names.setdefault(value, "v" + str(len(self.names)))

    def visit_Name(self, node):
        node.id = self.name(node.id)
        return node

    def visit_arg(self, node):
        node.arg = self.name(node.arg)
        return self.generic_visit(node)


def inspect(item):
    try:
        tree = ast.parse(item["source"], filename=item["path"])
        functions = []
        for node in ast.walk(tree):
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                body = [n for n in node.body if not (isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant) and isinstance(n.value.value, str))]
                if len(list(ast.walk(ast.Module(body=body, type_ignores=[])))) < 20:
                    continue
                normalized = Normalize().visit(copy.deepcopy(ast.Module(body=body, type_ignores=[])))
                value = ast.dump(normalized, include_attributes=False)
                functions.append({"name": node.name, "line": node.lineno, "hash": hashlib.sha256(value.encode()).hexdigest()})
        return {"path": item["path"], "status": "PARSED", "functions": functions}
    except (SyntaxError, ValueError, RecursionError):
        return {"path": item["path"], "status": "UNSUPPORTED", "functions": []}


if __name__ == "__main__":
    print(json.dumps([inspect(item) for item in json.load(sys.stdin)]))
