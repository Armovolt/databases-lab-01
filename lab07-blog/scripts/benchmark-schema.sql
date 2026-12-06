CREATE TEMP TABLE users (
    id text PRIMARY KEY,
    name text NOT NULL,
    role text NOT NULL CHECK (role IN ('author', 'reader', 'admin'))
);
CREATE TEMP TABLE categories (
    id text PRIMARY KEY,
    name text NOT NULL,
    description text NOT NULL
);
CREATE TEMP TABLE posts (
    id text PRIMARY KEY,
    author_id text NOT NULL REFERENCES users(id),
    category_id text NOT NULL REFERENCES categories(id),
    title text NOT NULL,
    excerpt text NOT NULL,
    content text NOT NULL,
    created_at timestamptz NOT NULL,
    views integer NOT NULL CHECK (views >= 0)
);
CREATE TEMP TABLE comments (
    id text PRIMARY KEY,
    post_id text NOT NULL REFERENCES posts(id),
    author_id text NOT NULL REFERENCES users(id),
    parent_id text REFERENCES comments(id),
    body text NOT NULL,
    status text NOT NULL CHECK (status IN ('approved', 'pending', 'rejected')),
    created_at timestamptz NOT NULL
);
CREATE TEMP TABLE post_tags (
    post_id text REFERENCES posts(id), tag text NOT NULL, PRIMARY KEY (post_id, tag)
);
CREATE TEMP TABLE votes (
    post_id text REFERENCES posts(id), user_id text REFERENCES users(id),
    value smallint NOT NULL CHECK (value IN (-1, 1)), PRIMARY KEY (post_id, user_id)
);
CREATE INDEX posts_author_date ON posts(author_id, created_at DESC, id);
CREATE INDEX posts_category_date ON posts(category_id, created_at DESC, id);
CREATE INDEX posts_date ON posts(created_at DESC, id);
CREATE INDEX comments_post_date ON comments(post_id, created_at, id);
