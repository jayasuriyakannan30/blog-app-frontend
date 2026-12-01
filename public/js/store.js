async function request(path, method = "GET", data) {
  const options = { method };
  if (method !== "GET") {
    options.headers = { "Content-Type": "application/json" };
    options.body = JSON.stringify(data ?? {});
  }
  const response = await fetch("/api" + path, options);
  if (response.status === 204) return null;
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "The request failed.");
    error.status = response.status;
    throw error;
  }
  return result;
}

let user;
export async function loadSession() {
  try {
    user = await request("/me");
  } catch (error) {
    if (error.status !== 401) throw error;
    user = null;
  }
  return user;
}

export const currentUser = () => user;
export const registerUser = (data) => request("/register", "POST", data);
export const loginUser = (data) => request("/login", "POST", data);
export const logout = () => request("/logout", "POST");
export const listPosts = ({ authorId } = {}) => request(authorId ? "/my/posts" : "/posts");
const postPath = (id) => "/posts/" + encodeURIComponent(id);
export async function getPost(id) {
  try {
    return await request(postPath(id));
  } catch (error) {
    if (error.status === 404) return null;
    throw error;
  }
}
export const createPost = (data) => request("/posts", "POST", data);
export const updatePost = (id, data) => request(postPath(id), "PATCH", data);
export const deletePost = (id) => request(postPath(id), "DELETE");
