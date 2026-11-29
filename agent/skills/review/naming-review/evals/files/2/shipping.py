class Consignment:
    def __init__(self, items):
        self.items = items

def build_consignment(items):
    return Consignment(items)

def total_weight(consignment):
    return sum(i.kg for i in consignment.items)

for i in range(3):
    pass

def handle(err, ctx):
    return str(err), ctx
