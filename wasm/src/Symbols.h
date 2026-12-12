#pragma once
#include "Luau/Allocator.h"
#include "Luau/Parser.h"
#include <sstream>
#include <unordered_map>
#include <unordered_set>

namespace symbols {
using namespace Luau;

// Keys live only for one parse. Locals use the parser's lexical bindings.
// The worker joins module exports to references across project files.
struct Collector : AstVisitor {
    std::ostringstream out;
    bool first = true;
    AstStatBlock* root;
    std::unordered_map<AstLocal*, std::string> owners;
    std::unordered_set<AstExpr*> writes;
    std::unordered_map<std::string, std::string> types;

    static std::string id(Location loc) {
        return std::to_string(loc.begin.line) + ":" + std::to_string(loc.begin.column);
    }

    void emit(Location loc, std::string name, std::string key, bool declaration = false) {
        if (!first) out << ",";
        first = false;
        out << "[" << loc.begin.line << "," << loc.begin.column << "," << json::string(name)
            << "," << json::string(key) << "," << declaration << "]";
    }

    void local(AstLocal* l) {
        emit(l->location, l->name.value, "local:" + id(l->location), true);
    }

    std::string owner(AstLocal* l) {
        auto it = owners.find(l);
        return it == owners.end() ? "object:" + id(l->location) : it->second;
    }

    std::string object(AstExpr* expr) {
        if (auto l = expr->as<AstExprLocal>()) return owner(l->local);
        if (expr->is<AstExprTable>()) return "table:" + id(expr->location);
        if (auto call = expr->as<AstExprCall>(); call && call->args.size == 1) {
            auto f = call->func->as<AstExprGlobal>();
            auto path = call->args.data[0]->as<AstExprConstantString>();
            if (f && f->name == "require" && path)
                return "import:" + std::string(path->value.data, path->value.size);
        }
        return "";
    }

    bool visit(AstStatBlock* block) override {
        auto outer = types;
        for (auto stat : block->body) {
            if (auto alias = stat->as<AstStatTypeAlias>()) {
                std::string key = alias->exported && block == root ? std::string("export:") + alias->name.value
                    : "type:" + id(alias->nameLocation);
                types[alias->name.value] = key;
                emit(alias->nameLocation, alias->name.value, key, true);
            }
            if (block == root) {
                if (auto ret = stat->as<AstStatReturn>(); ret && ret->list.size == 1) {
                    auto key = object(ret->list.data[0]);
                    if (!key.empty()) emit(ret->location, "", "return:" + key);
                }
            }
            if (auto vars = stat->as<AstStatLocal>()) {
                for (size_t i = 0; i < vars->vars.size && i < vars->values.size; ++i) {
                    auto key = object(vars->values.data[i]);
                    if (!key.empty()) owners[vars->vars.data[i]] = key;
                }
            }
        }
        for (auto stat : block->body) stat->visit(this);
        types = std::move(outer);
        return false;
    }

    bool visit(AstStatLocal* n) override { for (auto v : n->vars) local(v); return true; }
    bool visit(AstStatLocalFunction* n) override { local(n->name); return true; }
    bool visit(AstStatFor* n) override { local(n->var); return true; }
    bool visit(AstStatForIn* n) override { for (auto v : n->vars) local(v); return true; }
    // Generic parameters shadow outer aliases only within their owner.
    AstNode* scoped = nullptr;
    template<typename T>
    bool generics(T* n) {
        if (scoped == n || !n->generics.size) return true;
        auto outer = types;
        for (auto g : n->generics) {
            auto key = "generic:" + id(g->location);
            types[g->name.value] = key;
            emit(g->location, g->name.value, key, true);
        }
        auto previous = scoped;
        scoped = n;
        n->visit(this);
        scoped = previous;
        types = std::move(outer);
        return false;
    }
    bool visit(AstStatTypeAlias* n) override { return generics(n); }
    bool visit(AstTypeFunction* n) override { return generics(n); }
    bool visit(AstExprFunction* n) override {
        if (!generics(n)) return false;
        for (auto v : n->args) local(v);
        return true;
    }
    bool visit(AstExprLocal* n) override {
        emit(n->location, n->local->name.value, "local:" + id(n->local->location));
        return true;
    }
    bool visit(AstStatFunction* n) override {
        writes.insert(n->name);
        if (auto method = n->name->as<AstExprIndexName>(); method && n->func->self)
            owners[n->func->self] = object(method->expr);
        return true;
    }
    bool visit(AstStatAssign* n) override { for (auto v : n->vars) writes.insert(v); return true; }
    bool visit(AstExprGlobal* n) override {
        emit(n->location, n->name.value, std::string("global:") + n->name.value, writes.count(n));
        return true;
    }
    bool visit(AstExprTable* n) override {
        for (auto item : n->items) {
            if (item.kind != AstExprTable::Item::Kind::Record) continue;
            if (auto key = item.key->as<AstExprConstantString>()) {
                std::string name(key->value.data, key->value.size);
                emit(key->location, name, object(n) + "." + name, true);
            }
        }
        return true;
    }
    bool visit(AstExprIndexName* n) override {
        auto key = object(n->expr);
        if (!key.empty()) emit(n->indexLocation, n->index.value, key + "." + n->index.value, writes.count(n));
        return true;
    }
    bool visit(AstExprCall* n) override {
        auto key = object(n);
        if (!key.empty()) emit(n->args.data[0]->location, key.substr(7), key);
        return true;
    }
    bool visit(AstType* n) override { return true; }
    bool visit(AstTypePack* n) override { return true; }
    bool visit(AstTypeReference* n) override {
        std::string name = n->name.value;
        if (n->prefixLocal && n->prefixLocation) {
            auto l = n->prefixLocal;
            emit(*n->prefixLocation, l->name.value, "local:" + id(l->location));
            emit(n->nameLocation, name, owner(l) + "#" + name);
        } else if (!n->prefix) {
            auto it = types.find(name);
            emit(n->nameLocation, name, it == types.end() ? "ambient:" + name : it->second);
        }
        return true;
    }
};

inline std::string collect(const char* code) {
    Allocator alloc;
    AstNameTable names(alloc);
    auto result = Parser::parse(code, strlen(code), names, alloc);
    Collector visitor;
    visitor.root = result.root;
    if (result.root) result.root->visit(&visitor);
    return "[" + visitor.out.str() + "]";
}
}
